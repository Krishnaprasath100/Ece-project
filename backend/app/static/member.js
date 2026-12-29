const accountMenu = document.querySelector('.member-menu');
document.addEventListener('click', (e) => {
  if (!accountMenu.contains(e.target)) accountMenu.open = false;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') accountMenu.open = false;
});

function openLogoutDialog() {
  let dialog = document.querySelector('#logoutConfirmDialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'logoutConfirmDialog';
    dialog.className = 'logout-dialog';
    dialog.setAttribute('aria-labelledby', 'logoutDialogTitle');
    dialog.innerHTML = `
      <div class="logout-dialog-body">
        <div class="logout-dialog-icon" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>
          </svg>
        </div>
        <h2 id="logoutDialogTitle">Confirm Logout</h2>
        <p>Are you sure you want to log out of your ECE LAB account?</p>
        <div class="logout-dialog-actions">
          <button type="button" class="button-secondary logout-cancel-btn" data-logout-cancel>Cancel</button>
          <button type="button" class="logout-confirm-btn" data-logout-confirm>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>
            <span>Yes, Log Out</span>
          </button>
        </div>
      </div>`;
    document.body.append(dialog);
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
    dialog.querySelector('[data-logout-cancel]').onclick = () => dialog.close();
    dialog.querySelector('[data-logout-confirm]').onclick = async (e) => {
      const btn = e.currentTarget;
      const label = btn.querySelector('span');
      btn.disabled = true;
      if (label) label.textContent = 'Logging out…';
      try {
        const response = await fetch('/account/logout', { method: 'POST' });
        if (response.ok) location.replace('/');
        else {
          btn.disabled = false;
          if (label) label.textContent = 'Yes, Log Out';
        }
      } catch {
        btn.disabled = false;
        if (label) label.textContent = 'Yes, Log Out';
      }
    };
  }
  const confirmBtn = dialog.querySelector('[data-logout-confirm]');
  confirmBtn.disabled = false;
  const label = confirmBtn.querySelector('span');
  if (label) label.textContent = 'Yes, Log Out';
  if (!dialog.open) dialog.showModal();
}

document.querySelector('#openProfile')?.addEventListener('click', () => {
  accountMenu.open = false;
  if (typeof setPage === 'function') setPage('profile');
});

document.querySelector('#signOut').onclick = () => {
  accountMenu.open = false;
  openLogoutDialog();
};

window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
window.addEventListener('focus', async () => {
  const response = await fetch('/account/me');
  if (response.ok && String((await response.json())?.id) !== document.body.dataset.member)
    location.reload();
});
