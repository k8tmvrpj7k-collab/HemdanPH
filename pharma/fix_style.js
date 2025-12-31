const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'assets/css/style.css');
// Use binary encoding to handle potential null bytes safely, then convert to string
const buf = fs.readFileSync(filePath);
let str = buf.toString('utf8');

const marker = '.dashboard-filter-controls .field:last-child';
const markerPos = str.lastIndexOf(marker);

if (markerPos === -1) {
    console.error('Marker not found!');
    process.exit(1);
}

// Extract everything up to the marker
const preMarker = str.substring(0, markerPos);

// Define the correct ending of the file (before our new CSS)
// Based on previous reads:
// Indentation: 4 spaces for the selector
const correctEnd = `    .dashboard-filter-controls .field:last-child {
      margin-bottom: 0 !important;
    }
  }
}
`;

const newCSS = `
/* Global Cash Pill - Fixed Floating Indicator */
.cash-pill {
  position: fixed;
  bottom: calc(16px + env(safe-area-inset-bottom));
  left: 16px;
  z-index: 9999;
  background: var(--premium-success, #10b981);
  border-radius: 50px;
  padding: 10px 16px;
  box-shadow: 0 4px 12px rgba(16, 185, 129, 0.3);
  display: flex;
  align-items: center;
  gap: 8px;
  color: white;
  font-family: 'Tajawal', sans-serif;
  font-weight: 700;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  pointer-events: auto;
  cursor: default;
  direction: rtl;
}

html[dir="ltr"] .cash-pill {
  left: auto;
  right: 16px;
  direction: ltr;
}

html[dir="rtl"] .cash-pill {
  left: 16px;
  right: auto;
}

.cash-pill__label {
  font-size: 0.85rem;
  opacity: 0.9;
  font-weight: 500;
}

.cash-pill__value {
  font-size: 1.1rem;
  font-weight: 800;
  letter-spacing: 0.5px;
}

.cash-pill__currency {
  font-size: 0.75rem;
  opacity: 0.8;
  margin-right: 2px;
}

.cash-pill:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(16, 185, 129, 0.4);
}

@media (max-width: 480px) {
  .cash-pill {
    bottom: calc(12px + env(safe-area-inset-bottom));
    left: 12px;
    padding: 8px 14px;
  }
  
  html[dir="ltr"] .cash-pill {
    right: 12px;
  }
  
  html[dir="rtl"] .cash-pill {
    left: 12px;
  }

  .cash-pill__label {
    display: inline-block;
    font-size: 0.75rem;
  }
}
`;

const cleanContent = preMarker + correctEnd + newCSS;

fs.writeFileSync(filePath, cleanContent, 'utf8');
console.log("Fixed style.css");
