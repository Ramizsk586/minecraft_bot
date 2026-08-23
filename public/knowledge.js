// --- Window Controls ---
(function() {
    if (window.__titlebarInitialized) return;
    window.__titlebarInitialized = true;

    function getInvoke() {
        if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function') {
            return window.__TAURI__.core.invoke;
        }
        return null;
    }

    if (window.__TAURI__) {
        document.body.classList.add('tauri-active');
    }

    var minBtn = document.getElementById('titlebar-minimize');
    var maxBtn = document.getElementById('titlebar-maximize');
    var closeBtn = document.getElementById('titlebar-close');
    var maxIcon = document.getElementById('maximize-icon');
    var titlebar = document.getElementById('custom-titlebar');

    function updateMaxIcon(isMax) {
        if (!maxIcon) return;
        if (isMax) {
            maxIcon.innerHTML = '<rect x="3.5" y="0.5" width="7" height="7" /><rect x="1.5" y="3.5" width="7" height="7" />';
            if (maxBtn) maxBtn.title = "Restore";
        } else {
            maxIcon.innerHTML = '<rect x="1.5" y="1.5" width="9" height="9" />';
            if (maxBtn) maxBtn.title = "Maximize";
        }
    }

    if (minBtn) {
        minBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            var invoke = getInvoke();
            if (invoke) {
                invoke('minimize_window').catch(function(err) { console.error('Minimize error:', err); });
            } else if (window.__TAURI__ && window.__TAURI__.window) {
                window.__TAURI__.window.getCurrentWindow().minimize();
            }
        });
    }

    if (maxBtn) {
        maxBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            var invoke = getInvoke();
            if (invoke) {
                invoke('maximize_window').then(function() {
                    if (invoke) {
                        invoke('is_window_maximized').then(updateMaxIcon).catch(function() {});
                    }
                }).catch(function(err) { console.error('Maximize error:', err); });
            } else if (window.__TAURI__ && window.__TAURI__.window) {
                var w = window.__TAURI__.window.getCurrentWindow();
                w.toggleMaximize().then(function() {
                    w.isMaximized().then(updateMaxIcon);
                });
            }
        });
    }

    if (closeBtn) {
        closeBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            var invoke = getInvoke();
            if (invoke) {
                invoke('close_window').catch(function() { window.close(); });
            } else if (window.__TAURI__ && window.__TAURI__.window) {
                window.__TAURI__.window.getCurrentWindow().close();
            } else {
                window.close();
            }
        });
    }

    if (titlebar) {
        titlebar.addEventListener('dblclick', function(e) {
            if (e.target.closest('.titlebar-controls')) return;
            var invoke = getInvoke();
            if (invoke) {
                invoke('maximize_window').then(function() {
                    invoke('is_window_maximized').then(updateMaxIcon).catch(function() {});
                }).catch(function() {});
            } else if (window.__TAURI__ && window.__TAURI__.window) {
                var w = window.__TAURI__.window.getCurrentWindow();
                w.toggleMaximize().then(function() {
                    w.isMaximized().then(updateMaxIcon);
                });
            }
        });
    }

    if (window.__TAURI__ && window.__TAURI__.event && window.__TAURI__.event.listen) {
        window.__TAURI__.event.listen('window:maximized', function (event) {
            updateMaxIcon(event.payload);
        });
    }
})();

// --- Knowledge Bank Functionality ---
let allMemories = [];

function updateStats() {
    const statTotal = document.getElementById('stat-total');
    const statLocs = document.getElementById('stat-locations');
    const statRl = document.getElementById('stat-rl');

    if (statTotal) statTotal.innerText = allMemories.length;
    if (statLocs) statLocs.innerText = allMemories.filter(m => m.category === 'location').length;
    if (statRl) statRl.innerText = allMemories.filter(m => m.category === 'rl_critique').length;
}

async function loadMemories() {
    const listEl = document.getElementById('memory-list');
    if (!listEl) return;
    try {
        const res = await fetch('/api/knowledge');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        allMemories = data.memories || [];
        renderMemories();
        updateStats();
    } catch (err) {
        listEl.innerHTML = `<div class="empty-state" style="color: var(--accent-red);">Failed to load memories: ${escapeHtml(err.message)}</div>`;
    }
}

function renderMemories() {
    const listEl = document.getElementById('memory-list');
    if (!listEl) return;

    const searchInput = document.getElementById('search-input');
    const catSelect = document.getElementById('category-filter');

    const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
    const catFilter = catSelect ? catSelect.value : 'all';

    const filtered = allMemories.filter(m => {
        const matchesSearch = !search || m.text.toLowerCase().includes(search) || (m.shortId && m.shortId.toLowerCase().includes(search));
        const matchesCat = catFilter === 'all' || m.category === catFilter;
        return matchesSearch && matchesCat;
    });

    if (filtered.length === 0) {
        listEl.innerHTML = `<div class="empty-state">No matching memories found.</div>`;
        return;
    }

    listEl.innerHTML = filtered.map(m => {
        const catClass = m.category || 'general';
        const catName = m.category ? m.category.replace('_', ' ') : 'general';
        const coordsBadge = m.coords ? `<span class="badge-coords">XYZ: ${m.coords.x}, ${m.coords.y}, ${m.coords.z}</span>` : '';
        const timeStr = m.createdAt ? new Date(m.createdAt).toLocaleDateString() + ' ' + new Date(m.createdAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : '';

        return `
            <div class="memory-card">
                <div class="memory-header">
                    <div class="memory-badges">
                        <span class="badge-id">${escapeHtml(m.shortId)}</span>
                        <span class="badge-cat ${escapeHtml(catClass)}">${escapeHtml(catName)}</span>
                        ${coordsBadge}
                    </div>
                </div>
                <div class="memory-text">${escapeHtml(m.text)}</div>
                <div class="memory-footer">
                    <span class="memory-time">${escapeHtml(timeStr)}</span>
                    <div class="memory-actions">
                        <button class="btn-icon" data-copy="${escapeHtml(m.text)}" title="Copy Text">
                            <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                        </button>
                        <button class="btn-icon danger" data-delete="${escapeHtml(m.shortId)}" title="Delete Memory">
                            <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    listEl.querySelectorAll('[data-copy]').forEach(btn => {
        btn.addEventListener('click', () => {
            const text = btn.getAttribute('data-copy');
            navigator.clipboard.writeText(text);
        });
    });

    listEl.querySelectorAll('[data-delete]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const shortId = btn.getAttribute('data-delete');
            if (!confirm(`Delete memory ${shortId}?`)) return;
            try {
                const res = await fetch(`/api/knowledge/${encodeURIComponent(shortId)}`, { method: 'DELETE' });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                loadMemories();
            } catch (err) {
                alert(`Failed to delete memory: ${err.message}`);
            }
        });
    });
}

function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function initMdBook() {
    const sidebar = document.getElementById('mdbook-sidebar');
    const titlebarToggleBtn = document.getElementById('titlebar-toggle-sidebar');
    const resizer = document.getElementById('sidebar-resizer');

    function toggleSidebar() {
        if (sidebar) {
            sidebar.classList.toggle('collapsed');
        }
    }

    // 4-Stage Cyclic Sidebar Toggle sequence while viewing Knowledge panel:
    // 1st click: collapse main app slidepanel
    // 2nd click: collapse knowledge page slidepanel
    // 3rd click: uncollapse knowledge page slidepanel
    // 4th click: uncollapse main app slidepanel
    let kbToggleStage = 0;

    function handleSidebarToggle(e) {
        if (e) e.stopPropagation();
        const kbPane = document.getElementById('tab-knowledge');
        const mainSidebar = document.querySelector('.sidebar');
        const kbActive = !!(kbPane && kbPane.classList.contains('active')) || (!mainSidebar && !!sidebar);

        if (kbActive && sidebar && mainSidebar) {
            const mainCollapsed = mainSidebar.classList.contains('collapsed');
            const kbCollapsed = sidebar.classList.contains('collapsed');

            // Sync toggle stage if DOM was modified externally via hotkeys
            if (!mainCollapsed && !kbCollapsed) {
                kbToggleStage = 0;
            } else if (mainCollapsed && !kbCollapsed && kbToggleStage !== 3) {
                kbToggleStage = 1;
            } else if (mainCollapsed && kbCollapsed) {
                kbToggleStage = 2;
            }

            if (kbToggleStage === 0) {
                // 1st click: collapse main app slidepanel
                mainSidebar.classList.add('collapsed');
                sidebar.classList.remove('collapsed');
                kbToggleStage = 1;
            } else if (kbToggleStage === 1) {
                // 2nd click: collapse knowledge page slidepanel
                sidebar.classList.add('collapsed');
                mainSidebar.classList.add('collapsed');
                kbToggleStage = 2;
            } else if (kbToggleStage === 2) {
                // 3rd click: uncollapse knowledge page slidepanel
                sidebar.classList.remove('collapsed');
                mainSidebar.classList.add('collapsed');
                kbToggleStage = 3;
            } else {
                // 4th click: uncollapse main app slidepanel (back to initial state)
                mainSidebar.classList.remove('collapsed');
                sidebar.classList.remove('collapsed');
                kbToggleStage = 0;
            }
            return;
        }

        if (mainSidebar) {
            mainSidebar.classList.toggle('collapsed');
        } else if (sidebar) {
            sidebar.classList.toggle('collapsed');
        }
    }

    if (titlebarToggleBtn) titlebarToggleBtn.addEventListener('click', handleSidebarToggle);

    document.addEventListener('keydown', (e) => {
        const isFormField = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
        if (isFormField) return;

        // Alt+S toggles the MAIN app sidebar only (not the knowledge reader sidebar)
        if (e.altKey && e.key.toLowerCase() === 's') {
            e.preventDefault();
            const mainSidebar = document.querySelector('.sidebar');
            if (mainSidebar) mainSidebar.classList.toggle('collapsed');
            return;
        }

        // S toggles the knowledge reader sidebar
        if (e.key.toLowerCase() === 's') {
            toggleSidebar();
        }
    });

    if (resizer && sidebar) {
        let isDragging = false;

        resizer.addEventListener('mousedown', (e) => {
            isDragging = true;
            resizer.classList.add('dragging');
            document.body.style.cursor = 'col-resize';
            e.preventDefault();
        });

        document.addEventListener('mousemove', (e) => {
            if (!isDragging) return;
            const sidebarRect = sidebar.getBoundingClientRect();
            const newWidth = e.clientX - sidebarRect.left;
            if (newWidth >= 160 && newWidth <= 500) {
                sidebar.style.width = newWidth + 'px';
            }
        });

        document.addEventListener('mouseup', () => {
            if (isDragging) {
                isDragging = false;
                resizer.classList.remove('dragging');
                document.body.style.cursor = '';
            }
        });
    }

    const tocLinks = document.querySelectorAll('.toc-link');
    tocLinks.forEach(link => {
        link.addEventListener('click', () => {
            tocLinks.forEach(l => l.classList.remove('active'));
            link.classList.add('active');
        });
    });
}


document.addEventListener('DOMContentLoaded', () => {
    initMdBook();
    const searchInput = document.getElementById('search-input');
    const catFilter = document.getElementById('category-filter');
    const refreshBtn = document.getElementById('btn-refresh');

    if (searchInput) searchInput.addEventListener('input', renderMemories);
    if (catFilter) catFilter.addEventListener('change', renderMemories);
    if (refreshBtn) refreshBtn.addEventListener('click', loadMemories);

    const modal = document.getElementById('add-modal');
    const addBtn = document.getElementById('btn-add-memory');
    const cancelBtn = document.getElementById('modal-cancel');
    const submitBtn = document.getElementById('modal-submit');

    if (addBtn && modal) {
        addBtn.addEventListener('click', () => {
            document.getElementById('modal-text').value = '';
            modal.classList.add('active');
        });
    }

    if (cancelBtn && modal) {
        cancelBtn.addEventListener('click', () => {
            modal.classList.remove('active');
        });
    }

    if (submitBtn && modal) {
        submitBtn.addEventListener('click', async () => {
            const text = document.getElementById('modal-text').value.trim();
            const category = document.getElementById('modal-category').value;
            if (!text) {
                alert('Please enter memory text.');
                return;
            }

            try {
                const res = await fetch('/api/knowledge', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text, category })
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                modal.classList.remove('active');
                loadMemories();
            } catch (err) {
                alert(`Failed to save memory: ${err.message}`);
            }
        });
    }

    loadMemories();
});