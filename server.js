const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = require('socket.io')(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Liquidation data storage
let liquidationData = {
  totalLiquidated: 0,
  revenue: 0,
  liquidations: [], // Rolling list of liquidations (max 20)
  last24Hours: {
    totalLiquidated: 0,
    revenue: 0,
    count: 0
  }
};

// WebSocket connection to Lighter API
let lighterWS = null;
let reconnectInterval = null;

function connectToLighter() {
  console.log('Connecting to Lighter WebSocket...');
  
  lighterWS = new WebSocket('wss://mainnet.zklighter.elliot.ai/stream');
  
  lighterWS.on('open', () => {
    console.log('Connected to Lighter WebSocket');
    clearInterval(reconnectInterval);
    
    // Subscribe to executed transactions to catch liquidations
    // This doesn't require authentication and will show all executed transactions
    lighterWS.send(JSON.stringify({
      type: "subscribe",
      channel: "executed_transaction"
    }));
    
    // Also subscribe to trades which might include liquidation trades
    lighterWS.send(JSON.stringify({
      type: "subscribe",
      channel: "trade"
    }));
  });
  
  lighterWS.on('message', (data) => {
    try {
      const message = JSON.parse(data);
      processLighterMessage(message);
    } catch (error) {
      console.error('Error parsing Lighter message:', error);
    }
  });
  
  lighterWS.on('close', () => {
    console.log('Lighter WebSocket connection closed');
    // Reconnect after 5 seconds
    reconnectInterval = setInterval(connectToLighter, 5000);
  });
  
  lighterWS.on('error', (error) => {
    console.error('Lighter WebSocket error:', error);
  });
}

function processLighterMessage(message) {
  console.log('Received message:', message.type);
  
  // Check if this is an executed transaction
  if (message.type === 'update/executed_transaction' && message.transaction) {
    const tx = message.transaction;
    
    // Check if this is a liquidation transaction (type 15 is typically liquidation)
    if (tx.type === 15) {
      try {
        const info = JSON.parse(tx.info);
        const eventInfo = JSON.parse(tx.event_info);
        
        // Extract liquidation data from transaction info
        const liquidation = {
          id: tx.hash,
          timestamp: new Date(tx.executed_at * 1000).toISOString(),
          usdcAmount: parseFloat(eventInfo.u || 0), // usdc_amount from event_info
          size: parseFloat(eventInfo.s || 0), // size from event_info
          marketIndex: info.MarketIndex || eventInfo.m || 0,
          price: parseFloat(eventInfo.p || 0), // price from event_info
          avgPrice: parseFloat(eventInfo.ap || 0), // avg_price from event_info
          accountIndex: tx.account_index,
          nonce: tx.nonce
        };
        
        // Only add if we have valid liquidation data
        if (liquidation.usdcAmount > 0) {
          addLiquidation(liquidation);
        }
      } catch (error) {
        console.error('Error parsing liquidation transaction:', error);
      }
    }
  }
  
  // Check if this is a trade that might be a liquidation
  if (message.type === 'update/trade' && message.trade) {
    const trade = message.trade;
    
    // Check if this trade has liquidation characteristics
    // Large trades or specific trade types might indicate liquidations
    if (trade.usd_amount && parseFloat(trade.usd_amount) > 10000) { // Large trades
      const liquidation = {
        id: `trade_${trade.trade_id}`,
        timestamp: new Date(trade.timestamp * 1000).toISOString(),
        usdcAmount: parseFloat(trade.usd_amount),
        size: parseFloat(trade.size),
        marketIndex: trade.market_id,
        price: parseFloat(trade.price),
        avgPrice: parseFloat(trade.price),
        tradeId: trade.trade_id,
        isMakerAsk: trade.is_maker_ask
      };
      
      addLiquidation(liquidation);
    }
  }
  
  // Check if this is a liquidation notification (requires auth)
  if (message.type === 'update/notification' && message.notifs) {
    message.notifs.forEach(notif => {
      if (notif.kind === 'liquidation' && notif.content) {
        const liquidation = {
          id: notif.id,
          timestamp: new Date().toISOString(),
          usdcAmount: parseFloat(notif.content.usdc_amount),
          size: parseFloat(notif.content.size),
          marketIndex: notif.content.market_index,
          price: parseFloat(notif.content.price),
          avgPrice: parseFloat(notif.content.avg_price)
        };
        
        addLiquidation(liquidation);
      }
    });
  }
}

function addLiquidation(liquidation) {
  const revenue = liquidation.usdcAmount * 0.01; // 1% revenue
  
  // Update totals
  liquidationData.totalLiquidated += liquidation.usdcAmount;
  liquidationData.revenue += revenue;
  
  // Update 24-hour stats
  liquidationData.last24Hours.totalLiquidated += liquidation.usdcAmount;
  liquidationData.last24Hours.revenue += revenue;
  liquidationData.last24Hours.count += 1;
  
  // Add to rolling list (max 20)
  liquidationData.liquidations.unshift(liquidation);
  if (liquidationData.liquidations.length > 20) {
    liquidationData.liquidations = liquidationData.liquidations.slice(0, 20);
  }
  
  // Emit to connected clients
  io.emit('liquidationUpdate', liquidationData);
  
  console.log(`New liquidation: $${liquidation.usdcAmount.toFixed(2)} (Revenue: $${revenue.toFixed(2)})`);
}

// API Routes
app.get('/api/stats', (req, res) => {
  res.json(liquidationData);
});

app.get('/api/liquidations', (req, res) => {
  res.json(liquidationData.liquidations);
});

// Serve the main page
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Socket.IO connection handling
io.on('connection', (socket) => {
  console.log('Client connected');
  
  // Send current data to newly connected client
  socket.emit('liquidationUpdate', liquidationData);
  
  socket.on('disconnect', () => {
    console.log('Client disconnected');
  });
});

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Visit http://localhost:${PORT} to view the dashboard`);
  
  // Connect to Lighter WebSocket
  connectToLighter();
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('Shutting down gracefully...');
  if (lighterWS) {
    lighterWS.close();
  }
  server.close(() => {
    process.exit(0);
  });
});
