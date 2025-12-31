/**
 * branches-page.js
 * Logic specifically for the "All Branches" page (branches.html/index.html section)
 * Handles "Available Cash" display and isolation.
 */
(function() {
    const SELECTOR_ID = 'all-branches-branch-select';
    const VAL_ID = 'allb-cash-value';
    const LABEL_ID = 'allb-cash-label';
    const BREAKDOWN_ID = 'allb-breakdown';
    
    // Branch IDs (must match system keys)
    const BRANCHES = ['Qotour', 'Beltaj', 'Samatay'];

    function getCash(branchId) {
        if (window.treasuryOfBranch) {
            return window.treasuryOfBranch(branchId);
        }
        return 0;
    }

    function formatMoney(amount) {
        return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function render() {
        const selector = document.getElementById(SELECTOR_ID);
        // If selector is not found, maybe we are not on the page, or it's not rendered yet.
        // But render() is called when page is active.
        if (!selector) return;

        const selected = selector.value; // "ALL" or "Qotour", "Beltaj", "Samatay"
        
        const valEl = document.getElementById(VAL_ID);
        const labelEl = document.getElementById(LABEL_ID);
        const breakdownEl = document.getElementById(BREAKDOWN_ID);
        
        // Safety check
        if (!valEl) return;

        let total = 0;
        let displayText = '';
        let showBreakdown = false;

        if (selected === 'ALL' || selected === '' || !selected) {
            // Sum all
            let breakdownHtml = '';
            BRANCHES.forEach(b => {
                const c = getCash(b);
                total += c;
                breakdownHtml += `
                    <div class="allb-row">
                        <span>${b}</span>
                        <span>${formatMoney(c)}</span>
                    </div>
                `;
            });
            
            displayText = 'إجمالي كل الفروع';
            showBreakdown = true;
            if(breakdownEl) breakdownEl.innerHTML = breakdownHtml;
        } else {
            // Specific branch
            total = getCash(selected);
            // Map English ID to Arabic name if possible, or just use ID
            const names = {
                'Qotour': 'فرع قطور',
                'Beltaj': 'فرع بلتاج',
                'Samatay': 'فرع سماتاي'
            };
            displayText = names[selected] || selected;
            showBreakdown = false;
        }

        valEl.textContent = formatMoney(total);
        if(labelEl) labelEl.textContent = displayText;
        
        if(breakdownEl) {
            breakdownEl.style.display = showBreakdown ? 'block' : 'none';
        }
    }

    function init() {
        const selector = document.getElementById(SELECTOR_ID);
        if (selector) {
            selector.addEventListener('change', render);
            // Initial render
            render();
        }
        
        // Also hook into potential page visibility changes
        const section = document.getElementById('page-all-branches');
        if(section) {
            const observer = new MutationObserver((mutations) => {
                mutations.forEach((mutation) => {
                    if (mutation.type === 'attributes' && 
                        (mutation.attributeName === 'class' || mutation.attributeName === 'style')) {
                        if (section.classList.contains('active') || section.style.display !== 'none') {
                             // slight delay to allow app.js to update state if needed
                             setTimeout(render, 100);
                        }
                    }
                });
            });
            observer.observe(section, { attributes: true });
        }
        
        // Polling as backup (every 2 seconds) to ensure data is fresh if state changes elsewhere
        setInterval(() => {
            const section = document.getElementById('page-all-branches');
            if(section && (section.classList.contains('active') || section.style.display !== 'none')){
                 render();
            }
        }, 2000);
    }

    // Run init when DOM is ready or immediately
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();