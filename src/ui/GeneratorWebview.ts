import * as vscode from 'vscode';
import { ProjectStats } from '../analyzer/LaravelProjectAnalyzer';

export class GeneratorWebview {
    public static readonly viewType = 'laravelSmartModuleGenerator';

    public static show(context: vscode.ExtensionContext, stats: ProjectStats) {
        const panel = vscode.window.createWebviewPanel(
            this.viewType,
            'Laravel Smart Module Generator',
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
            }
        );

        panel.webview.html = this.getHtmlContent(stats);

        panel.webview.onDidReceiveMessage(
            (message: { command: string; data: any }) => {
                if (message.command === 'generate') {
                    vscode.commands.executeCommand(
                        'laravel-smart-module-generator.doGenerate',
                        message.data
                    );
                }
            },
            undefined,
            context.subscriptions
        );
    }

    private static getHtmlContent(stats: ProjectStats): string {
        const stackBadges = (Object.entries(stats.stack) as [string, boolean][])
            .filter(([, v]) => v)
            .map(([k]) => `<span class="badge">${k}</span>`)
            .join('');

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Laravel Smart Module Generator</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <style>
        body { background-color: #0f172a; color: #f8fafc; font-family: sans-serif; }
        .glass { background: rgba(30,41,59,0.7); backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,0.1); }
        .input-dark { background: #1e293b; border: 1px solid #334155; color: white; padding: 0.5rem 0.75rem; border-radius: 0.375rem; width: 100%; outline: none; }
        .input-dark:focus { border-color: #6366f1; }
        .btn-primary { background: linear-gradient(135deg, #6366f1 0%, #a855f7 100%); transition: all 0.2s; }
        .btn-primary:hover { transform: translateY(-1px); box-shadow: 0 4px 15px rgba(99,102,241,0.4); }
        .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }
        .badge { background: rgba(99,102,241,0.2); color: #a5b4fc; border: 1px solid rgba(99,102,241,0.3); padding: 2px 8px; border-radius: 9999px; font-size: 0.75rem; }
        .field-row { display: flex; gap: 12px; align-items: flex-end; background: rgba(30,41,59,0.5); padding: 12px; border-radius: 8px; border: 1px solid #334155; }
        .error-msg { color: #f87171; font-size: 0.75rem; margin-top: 4px; display: none; }
        .spinner { display: inline-block; width: 16px; height: 16px; border: 2px solid rgba(255,255,255,0.3); border-top-color: white; border-radius: 50%; animation: spin 0.7s linear infinite; vertical-align: middle; margin-right: 6px; }
        @keyframes spin { to { transform: rotate(360deg); } }
        #successBanner { display: none; background: rgba(16,185,129,0.15); border: 1px solid rgba(16,185,129,0.4); color: #6ee7b7; padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; }
    </style>
</head>
<body class="p-8">
<div class="max-w-4xl mx-auto">

    <header class="mb-8 flex justify-between items-start gap-4">
        <div>
            <h1 class="text-3xl font-bold" style="background: linear-gradient(135deg,#818cf8,#c084fc); -webkit-background-clip:text; -webkit-text-fill-color:transparent;">
                Smart Module Generator
            </h1>
            <p class="text-slate-400 mt-1">Generate robust Laravel modules intelligently.</p>
        </div>
        <div class="glass p-4 rounded-xl text-sm shrink-0">
            <p class="text-slate-400">Laravel <span class="text-indigo-400 font-mono font-bold">${stats.laravelVersion}</span></p>
            <div class="flex flex-wrap gap-1 mt-2">${stackBadges}</div>
        </div>
    </header>

    <div id="successBanner">
        Module generated successfully! Run <code>php artisan migrate</code> to apply the migration.
    </div>

    <div class="glass p-6 rounded-2xl mb-6">
        <h2 class="text-lg font-semibold mb-5 text-slate-200">Module Definition</h2>

        <div class="grid grid-cols-2 gap-4 mb-6">
            <div>
                <label class="block text-sm text-slate-400 mb-1">Module Name <span class="text-red-400">*</span></label>
                <input type="text" id="moduleName" placeholder="e.g. Paciente"
                    class="input-dark" oninput="clearNameError()">
                <p class="error-msg" id="nameError">Module name is required.</p>
            </div>
            <div>
                <label class="block text-sm text-slate-400 mb-1">Business Template</label>
                <select id="template" class="input-dark" onchange="onTemplateChange()">
                    <option value="custom">Custom Module</option>
                    <option value="inventory">Inventory System</option>
                    <option value="delivery">Delivery Tracking</option>
                    <option value="crm">Simple CRM</option>
                </select>
            </div>
        </div>

        <div id="fieldsSection">
            <div class="flex justify-between items-center mb-3">
                <h3 class="text-sm font-semibold text-slate-300 uppercase tracking-wide">Fields</h3>
                <button onclick="addField()" id="addFieldBtn"
                    class="text-indigo-400 hover:text-indigo-300 text-sm flex items-center gap-1 transition">
                    + Add Field
                </button>
            </div>
            <div id="fieldsContainer" class="space-y-3"></div>
        </div>

        <div id="templateInfo" class="hidden mt-4 p-3 rounded-lg bg-indigo-900/20 border border-indigo-500/20 text-sm text-indigo-300">
            Using predefined template fields. Switch to "Custom Module" to define your own.
        </div>
    </div>

    <div class="flex justify-end gap-3">
        <button onclick="resetForm()" class="px-5 py-2 rounded-lg text-slate-400 hover:text-white transition text-sm">Reset</button>
        <button onclick="generate()" id="generateBtn" class="btn-primary px-8 py-2 rounded-lg font-semibold text-white shadow-lg text-sm">
            Generate Module
        </button>
    </div>

</div>
<script>
    const vscode = acquireVsCodeApi();

    function makeFieldRow(name = '', type = 'string', unique = false, nullable = false) {
        const div = document.createElement('div');
        div.className = 'field-row';
        div.innerHTML = \`
            <div style="flex:1">
                <label class="block text-xs text-slate-400 mb-1">Field Name</label>
                <input type="text" class="field-name input-dark" placeholder="field_name" value="\${name}">
            </div>
            <div style="width:130px">
                <label class="block text-xs text-slate-400 mb-1">Type</label>
                <select class="field-type input-dark">
                    <option value="string" \${type==='string'?'selected':''}>String</option>
                    <option value="text" \${type==='text'?'selected':''}>Text</option>
                    <option value="integer" \${type==='integer'?'selected':''}>Integer</option>
                    <option value="date" \${type==='date'?'selected':''}>Date</option>
                    <option value="boolean" \${type==='boolean'?'selected':''}>Boolean</option>
                    <option value="foreignId" \${type==='foreignId'?'selected':''}>Foreign ID</option>
                </select>
            </div>
            <div class="flex gap-4 pb-1">
                <label class="flex items-center gap-1.5 cursor-pointer text-xs text-slate-400">
                    <input type="checkbox" class="field-unique" \${unique?'checked':''}>Unique
                </label>
                <label class="flex items-center gap-1.5 cursor-pointer text-xs text-slate-400">
                    <input type="checkbox" class="field-nullable" \${nullable?'checked':''}>Nullable
                </label>
            </div>
            <button onclick="this.closest('.field-row').remove()" class="text-red-400 hover:text-red-300 pb-1 shrink-0" title="Remove field">
                <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                </svg>
            </button>
        \`;
        return div;
    }

    function addField(name = '', type = 'string', unique = false, nullable = false) {
        document.getElementById('fieldsContainer').appendChild(makeFieldRow(name, type, unique, nullable));
    }

    function onTemplateChange() {
        const t = document.getElementById('template').value;
        const isCustom = t === 'custom';
        document.getElementById('addFieldBtn').style.display = isCustom ? '' : 'none';
        document.getElementById('templateInfo').classList.toggle('hidden', isCustom);
        document.getElementById('fieldsContainer').innerHTML = '';
        if (isCustom) { addField(); }
    }

    function clearNameError() {
        document.getElementById('nameError').style.display = 'none';
    }

    function resetForm() {
        document.getElementById('moduleName').value = '';
        document.getElementById('template').value = 'custom';
        document.getElementById('fieldsContainer').innerHTML = '';
        document.getElementById('successBanner').style.display = 'none';
        clearNameError();
        addField();
    }

    function generate() {
        const moduleName = document.getElementById('moduleName').value.trim();
        if (!moduleName) {
            document.getElementById('nameError').style.display = 'block';
            document.getElementById('moduleName').focus();
            return;
        }

        const template = document.getElementById('template').value;
        let fields = [];
        if (template === 'custom') {
            const rows = document.querySelectorAll('#fieldsContainer .field-row');
            fields = Array.from(rows)
                .map(el => ({
                    name: el.querySelector('.field-name').value.trim(),
                    type: el.querySelector('.field-type').value,
                    isUnique: el.querySelector('.field-unique').checked,
                    isNullable: el.querySelector('.field-nullable').checked,
                    isForeign: el.querySelector('.field-type').value === 'foreignId'
                        || el.querySelector('.field-name').value.trim().endsWith('_id'),
                }))
                .filter(f => f.name !== '');
        }

        const btn = document.getElementById('generateBtn');
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span>Generating...';

        vscode.postMessage({ command: 'generate', data: { name: moduleName, fields, template } });

        setTimeout(() => {
            btn.disabled = false;
            btn.innerHTML = 'Generate Module';
            document.getElementById('successBanner').style.display = 'block';
        }, 1200);
    }

    // init
    addField();
</script>
</body>
</html>`;
    }
}
