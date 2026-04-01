/**
 * Dashboard UI Application Logic
 */
const app = {
    state: {
        workflows: [],
        requests: [],
        currentView: 'dashboard',
        detailId: null,
        explainMode: false
    },

    // Initialize
    async init() {
        this.bindEvents();
        await this.loadWorkflows();
        await this.refreshDashboard();
        
        // Polling dashboard occasionally
        setInterval(() => {
            if (this.state.currentView === 'dashboard') {
                this.refreshDashboard(true);
            }
        }, 10000);
    },

    bindEvents() {
        // Navigation clicks
        document.querySelectorAll('.nav-item').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const view = e.target.getAttribute('data-view');
                if (view) this.switchView(view);
            });
        });

        // Form submission
        document.getElementById('submission-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            await this.submitRequest();
        });

        // Workflow selection change
        document.getElementById('workflow-select').addEventListener('change', (e) => {
            const wid = e.target.value;
            const hint = document.getElementById('schema-hint');
            if (!wid) {
                hint.innerText = 'Select a workflow to see its expected schema.';
                return;
            }
            const wf = this.state.workflows.find(w => w.id === wid);
            if (wf && wf.inputSchema) {
                const props = Object.keys(wf.inputSchema.properties).join(', ');
                hint.innerText = `Expected fields: ${props}`;
            } else {
                hint.innerText = 'No specific schema required.';
            }
        });
    },

    // Navigation
    switchView(viewId) {
        document.querySelectorAll('.view').forEach(v => {
            v.classList.add('hidden');
            v.classList.remove('active');
        });
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        
        const targetView = document.getElementById(`view-${viewId}`);
        if(targetView) {
            targetView.classList.remove('hidden');
            targetView.classList.add('active');
        }
        
        const navItem = document.querySelector(`[data-view="${viewId}"]`);
        if(navItem) navItem.classList.add('active');

        this.state.currentView = viewId;

        if (viewId === 'dashboard') this.refreshDashboard();
        if (viewId === 'workflows') this.renderWorkflowsGrid();
    },

    showDetails(requestId) {
        this.state.detailId = requestId;
        this.state.explainMode = false;
        document.getElementById('audit-explanation').classList.add('hidden');
        document.getElementById('audit-timeline').classList.remove('hidden');
        this.switchView('request-detail');
        this.loadRequestDetail(requestId);
    },

    // API Calls
    async api(path, options = {}) {
        try {
            const { headers, ...rest } = options;
            const url = `/api${path}`;
            const res = await fetch(url, {
                headers: { 'Content-Type': 'application/json', ...headers },
                ...rest
            });
            const data = await res.json();
            
            if (!res.ok) throw new Error(data.error?.message || data.error || 'API Error');
            return data;
        } catch (err) {
            this.showToast(`Error: ${err.message}`, 'error');
            throw err;
        }
    },

    async loadWorkflows() {
        try {
            const ws = await this.api('/workflows');
            // Ensure full configs are fetched
            this.state.workflows = await Promise.all(
                ws.map(w => this.api(`/workflows/${w.id}`))
            );
            
            const select = document.getElementById('workflow-select');
            select.innerHTML = '<option value="">-- Select a Workflow --</option>';
            this.state.workflows.forEach(w => {
                const opt = document.createElement('option');
                opt.value = w.id;
                opt.textContent = `${w.name} (v${w.version})`;
                select.appendChild(opt);
            });
        } catch (e) {
            console.error(e);
        }
    },

    async refreshDashboard(silent = false) {
        try {
            const requests = await this.api('/requests');
            this.state.requests = requests;
            
            const tbody = document.getElementById('requests-list');
            const emptyState = document.getElementById('empty-state');
            
            if (requests.length === 0) {
                tbody.innerHTML = '';
                emptyState.classList.remove('hidden');
            } else {
                emptyState.classList.add('hidden');
                tbody.innerHTML = requests.map(req => {
                    const date = new Date(req.createdAt).toLocaleString();
                    const badge = this.getStatusBadge(req.status);
                    return `
                        <tr>
                            <td style="font-family:monospace; font-size: 0.85rem;">${req.requestId}</td>
                            <td>${req.workflowId}</td>
                            <td>${badge}</td>
                            <td class="dim">${date}</td>
                            <td>
                                <button class="btn btn-sm btn-secondary" onclick="app.showDetails('${req.requestId}')">
                                    View details
                                </button>
                            </td>
                        </tr>
                    `;
                }).join('');
            }
            
            // Stats
            const stats = await this.api('/stats');
            document.getElementById('active-count').innerText = 
               (stats.byStatus['processing'] || 0) + (stats.byStatus['received'] || 0);
               
        } catch (e) {
            console.error(e);
        }
    },

    async submitRequest() {
        const payloadInput = document.getElementById('payload-input');
        const wfSelect = document.getElementById('workflow-select');
        const ikeyInput = document.getElementById('idempotency-key');
        const btn = document.getElementById('btn-submit');
        
        let payload;
        try {
            payload = JSON.parse(payloadInput.value);
        } catch (e) {
            return this.showToast('Invalid JSON payload format', 'error');
        }

        const headers = {};
        if (ikeyInput.value.trim()) {
            headers['Idempotency-Key'] = ikeyInput.value.trim();
        }

        try {
            btn.disabled = true;
            btn.textContent = 'Processing...';
            
            const result = await this.api('/requests', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    workflowId: wfSelect.value,
                    inputData: payload
                })
            });

            this.showToast('Workflow execution started!', 'success');
            
            // Briefly show dashboard then transition to detail
            this.switchView('dashboard');
            setTimeout(() => {
                this.showDetails(result.requestId);
            }, 500);
            
        } catch (e) {
            // Already handled by api()
        } finally {
            btn.disabled = false;
            btn.textContent = 'Execute Workflow';
        }
    },

    async loadRequestDetail(id) {
        document.getElementById('detail-id-label').innerText = id;
        
        try {
            const req = await this.api(`/requests/${id}`);
            document.getElementById('detail-workflow').innerText = req.workflowId;
            document.getElementById('detail-created').innerText = new Date(req.createdAt).toLocaleString();
            document.getElementById('detail-input-json').innerText = JSON.stringify(req.inputData, null, 2);
            document.getElementById('detail-status-badge').outerHTML = this.getStatusBadge(req.status, 'detail-status-badge', 'badge-lg');
            
            const actionDiv = document.getElementById('detail-actions');
            if (req.status === 'failed' || req.status === 'manual-review') {
                actionDiv.innerHTML = `<button class="btn btn-sm btn-primary" onclick="app.retryRequest('${req.requestId}')">Retry Failed Execution</button>`;
            } else {
                actionDiv.innerHTML = '';
            }
            
            // Load audit trail
            await this.loadAuditTrail(id);
            
        } catch (e) {
            console.error(e);
        }
    },

    async retryRequest(id) {
        try {
            await this.api(`/requests/${id}/retry`, { method: 'POST' });
            this.showToast('Retry triggered successfully', 'success');
            this.loadRequestDetail(id);
        } catch (e) {
            console.error(e);
        }
    },

    async loadAuditTrail(id) {
        const timeline = document.getElementById('audit-timeline');
        timeline.innerHTML = '<div class="dim">Loading trail...</div>';
        
        try {
            const trail = await this.api(`/requests/${id}/audit`);
            
            if (!trail || trail.length === 0) {
                timeline.innerHTML = '<div class="dim">No audit logs found.</div>';
                return;
            }

            timeline.innerHTML = trail.map(entry => {
                let statusClass = 'info';
                if (entry.action.includes('ERROR') || entry.action.includes('FAIL')) statusClass = 'error';
                else if (entry.action.includes('COMPLETE') || entry.action === 'RULES_EVALUATED') statusClass = 'success';
                
                const metaType = entry.stage ? `[${entry.stage}]` : '';
                
                return `
                    <div class="audit-entry ${statusClass}">
                        <div class="audit-meta">
                            <span>🕒 ${new Date(entry.timestamp).toLocaleTimeString()} ${metaType}</span>
                            <span>${entry.action}</span>
                        </div>
                        <div class="audit-title">${entry.details?.message || entry.action}</div>
                        ${this.renderAuditDetails(entry)}
                    </div>
                `;
            }).join('');
            
        } catch(e) {
            timeline.innerHTML = '<div class="dim" style="color:var(--danger)">Failed to load audit trail.</div>';
        }
    },

    renderAuditDetails(entry) {
        if (!entry.details) return '';
        
        let content = '';
        if (entry.action === 'RULES_EVALUATED') {
            const rules = entry.details.ruleDetails || [];
            content = rules.map(r => `[${r.passed ? 'PASS':'FAIL'}] ${r.ruleName}: ${r.reason}`).join('\n');
        } else if (entry.action === 'EXTERNAL_CALL') {
            content = `Dependency: ${entry.details.dependency}
Success: ${entry.details.success}
Latency: ${entry.details.latencyMs}ms
Response: ${JSON.stringify(entry.details.response)}`;
        } else {
            // filter out message to avoid duplication
            const copy = { ...entry.details };
            delete copy.message;
            if (Object.keys(copy).length > 0) {
                content = JSON.stringify(copy, null, 2);
            }
        }
        
        if (!content) return '';
        return `<div class="audit-details">${content}</div>`;
    },

    async toggleExplainMode() {
        this.state.explainMode = !this.state.explainMode;
        
        const rawView = document.getElementById('audit-timeline');
        const expView = document.getElementById('audit-explanation');
        const textNode = document.getElementById('explain-text');
        
        if (this.state.explainMode) {
            rawView.classList.add('hidden');
            expView.classList.remove('hidden');
            textNode.innerText = 'Generating explanation...';
            
            try {
                const expl = await this.api(`/requests/${this.state.detailId}/explain`);
                textNode.innerText = expl.explanation;
            } catch (e) {
                textNode.innerText = 'Failed to generate explanation.';
            }
        } else {
            expView.classList.add('hidden');
            rawView.classList.remove('hidden');
        }
    },

    fillSampleData() {
        const wfId = document.getElementById('workflow-select').value;
        const payloadInput = document.getElementById('payload-input');
        
        const samples = {
            'loan-approval': {
                applicantName: "Jane Doe",
                income: 60000,
                creditScore: 720,
                loanAmount: 25000,
                employmentStatus: "employed"
            },
            'claim-processing': {
                claimantName: "John Smith",
                policyNumber: "POL-987654",
                claimAmount: 8500,
                claimType: "auto",
                incidentDate: "2023-10-15T00:00:00Z",
                hasDocumentation: true,
                description: "Fender bender on highway"
            },
            'vendor-approval': {
                companyName: "Acme Corp Logistics",
                registrationNumber: "REG12345",
                annualRevenue: 2500000,
                country: "Canada",
                contactEmail: "legal@acmecorp.ca",
                hasComplianceCert: true,
                yearsInBusiness: 5
            }
        };

        if (!wfId) {
            this.showToast('Please select a workflow first.', 'error');
            return;
        }

        if (samples[wfId]) {
            payloadInput.value = JSON.stringify(samples[wfId], null, 2);
            document.getElementById('idempotency-key').value = `test-${Date.now()}`;
        }
    },

    renderWorkflowsGrid() {
        const grid = document.getElementById('workflows-grid');
        grid.innerHTML = this.state.workflows.map(w => `
            <div class="workflow-card">
                <div style="font-size: 0.8rem; color: var(--text-muted); text-transform:uppercase; margin-bottom:0.5rem">v${w.version}</div>
                <h3 style="margin-bottom:0.8rem; color:var(--primary)">${w.name}</h3>
                <p style="font-size: 0.9rem; color: var(--text-muted); margin-bottom:1rem; line-height: 1.4">${w.description}</p>
                <div style="background:var(--bg-dark); padding:0.5rem; border-radius:4px; font-size:0.8rem; font-family:monospace; color:#94a3b8">
                    ID: ${w.id}
                </div>
                <div style="margin-top:1rem; border-top: 1px solid var(--border-color); padding-top:1rem; font-size:0.85rem">
                    <strong>Stages:</strong> ${w.stages.length}<br/>
                    <strong>Required Fields:</strong> ${w.inputSchema?.required?.length || 0}
                </div>
            </div>
        `).join('');
    },

    getStatusBadge(status, id = '', extraClass = '') {
        const m = {
            'approved': 'success',
            'rejected': 'danger',
            'failed': 'danger',
            'processing': 'info',
            'manual-review': 'warning',
            'received': 'default'
        };
        const c = m[status] || 'default';
        return `<span id="${id}" class="badge badge-${c} ${extraClass}">${status}</span>`;
    },

    showToast(message, type = 'info') {
        const toast = document.getElementById('notification-toast');
        const content = document.getElementById('toast-message');
        
        content.innerText = message;
        if (type === 'error') toast.style.borderLeft = '4px solid var(--danger)';
        else if (type === 'success') toast.style.borderLeft = '4px solid var(--success)';
        else toast.style.borderLeft = 'none';

        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 4000);
    }
};

// Start
document.addEventListener('DOMContentLoaded', () => app.init());
