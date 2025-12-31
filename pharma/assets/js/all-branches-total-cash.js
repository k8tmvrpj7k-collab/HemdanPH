(function() {
  function renderTotalCash() {
    const elValue = document.getElementById('allbTotalCashValue');
    const pageEl = document.getElementById('page-all-branches');
    
    // Safety check for elements
    if (!elValue || !pageEl) return;

    // Visibility check: 
    // page is visible if computedStyle.display !== "none" and visibility !== "hidden"
    const style = window.getComputedStyle(pageEl);
    const isVisible = style.display !== 'none' && style.visibility !== 'hidden';
    
    if (!isVisible) return;

    // Check API availability
    if (!window.AppAPI || typeof window.AppAPI.getTotalTreasuryAllBranches !== 'function') {
      // Retry soon if API is not ready
      setTimeout(renderTotalCash, 200);
      return;
    }

    // Compute total using exposed API
    const total = window.AppAPI.getTotalTreasuryAllBranches();
    
    // Render
    elValue.textContent = total.toFixed(2);
  }

  // Run on load
  window.addEventListener('load', renderTotalCash);
  
  // Run immediately (in case load already fired or script is late)
  renderTotalCash();

  // Run periodically to catch async data updates
  setInterval(renderTotalCash, 800);
})();
