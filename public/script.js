// Socket.IO connection
const socket = io();

// DOM elements
const connectionStatus = document.getElementById('connectionStatus');
const statusText = document.getElementById('statusText');
const totalLiquidated = document.getElementById('totalLiquidated');
const revenue = document.getElementById('revenue');
const liquidationCount = document.getElementById('liquidationCount');
const allTimeTotal = document.getElementById('allTimeTotal');
const liquidationList = document.getElementById('liquidationList');
const timelineChart = document.getElementById('timelineChart');

// State
let currentData = {
    totalLiquidated: 0,
    revenue: 0,
    liquidations: [],
    last24Hours: {
        totalLiquidated: 0,
        revenue: 0,
        count: 0
    }
};

// Socket event handlers
socket.on('connect', () => {
    updateConnectionStatus(true);
    console.log('Connected to server');
});

socket.on('disconnect', () => {
    updateConnectionStatus(false);
    console.log('Disconnected from server');
});

socket.on('liquidationUpdate', (data) => {
    currentData = data;
    updateDashboard();
    console.log('Received liquidation update:', data);
});

// Update connection status
function updateConnectionStatus(connected) {
    if (connected) {
        connectionStatus.className = 'status-dot connected';
        statusText.textContent = 'Connected';
    } else {
        connectionStatus.className = 'status-dot disconnected';
        statusText.textContent = 'Disconnected';
    }
}

// Format currency
function formatCurrency(amount) {
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(amount);
}

// Format number
function formatNumber(num) {
    return new Intl.NumberFormat('en-US').format(num);
}

// Format timestamp
function formatTime(timestamp) {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}

// Update dashboard with current data
function updateDashboard() {
    // Update stats
    totalLiquidated.textContent = formatCurrency(currentData.last24Hours.totalLiquidated);
    revenue.textContent = formatCurrency(currentData.last24Hours.revenue);
    liquidationCount.textContent = formatNumber(currentData.last24Hours.count);
    allTimeTotal.textContent = formatCurrency(currentData.totalLiquidated);
    
    // Update liquidation list
    updateLiquidationList();
    
    // Update timeline chart
    updateTimelineChart();
}

// Update liquidation list
function updateLiquidationList() {
    if (currentData.liquidations.length === 0) {
        liquidationList.innerHTML = '<div class="no-data">No liquidations yet...</div>';
        return;
    }
    
    liquidationList.innerHTML = currentData.liquidations.map((liquidation, index) => {
        const revenue = liquidation.usdcAmount * 0.01;
        const isNew = index === 0; // Mark the first item as new
        
        return `
            <div class="liquidation-item ${isNew ? 'new' : ''}" data-index="${index}">
                <div class="liquidation-info">
                    <div class="liquidation-amount">${formatCurrency(liquidation.usdcAmount)}</div>
                    <div class="liquidation-details">
                        <span>Size: ${liquidation.size}</span>
                        <span>Price: ${formatCurrency(liquidation.price)}</span>
                        <span>Market: ${liquidation.marketIndex}</span>
                    </div>
                </div>
                <div class="liquidation-revenue">
                    <div>Revenue: ${formatCurrency(revenue)}</div>
                    <div class="liquidation-time">${formatTime(liquidation.timestamp)}</div>
                </div>
            </div>
        `;
    }).join('');
    
    // Add stacking effect to items
    const items = liquidationList.querySelectorAll('.liquidation-item');
    items.forEach((item, index) => {
        if (index > 0) {
            item.style.transform = `translateY(${index * 2}px) scale(${1 - index * 0.02})`;
            item.style.zIndex = 20 - index;
        }
    });
}

// Update timeline chart
function updateTimelineChart() {
    if (currentData.liquidations.length === 0) {
        timelineChart.innerHTML = '<div class="no-data">Waiting for data...</div>';
        return;
    }
    
    // Calculate max amount for scaling
    const maxAmount = Math.max(...currentData.liquidations.map(l => l.usdcAmount));
    
    timelineChart.innerHTML = currentData.liquidations.map((liquidation, index) => {
        const height = (liquidation.usdcAmount / maxAmount) * 100;
        const delay = index * 0.1; // Stagger animation
        
        return `
            <div class="chart-bar" 
                 style="height: ${height}%; animation-delay: ${delay}s;" 
                 data-amount="${formatCurrency(liquidation.usdcAmount)}"
                 title="${formatCurrency(liquidation.usdcAmount)} at ${formatTime(liquidation.timestamp)}">
            </div>
        `;
    }).join('');
}

// Add liquidation to current data
function addLiquidation(liquidation) {
    const revenue = liquidation.usdcAmount * 0.01;
    
    // Update totals
    currentData.totalLiquidated += liquidation.usdcAmount;
    currentData.revenue += revenue;
    
    // Update 24-hour stats
    currentData.last24Hours.totalLiquidated += liquidation.usdcAmount;
    currentData.last24Hours.revenue += revenue;
    currentData.last24Hours.count += 1;
    
    // Add to rolling list (max 20)
    currentData.liquidations.unshift(liquidation);
    if (currentData.liquidations.length > 20) {
        currentData.liquidations = currentData.liquidations.slice(0, 20);
    }
    
    // Update dashboard
    updateDashboard();
    
    console.log(`New liquidation: ${formatCurrency(liquidation.usdcAmount)} (Revenue: ${formatCurrency(revenue)})`);
}

// Initialize dashboard
function init() {
    updateDashboard();
    console.log('Dashboard initialized. Waiting for real liquidation data from WebSocket...');
}

// Start the application
init();
