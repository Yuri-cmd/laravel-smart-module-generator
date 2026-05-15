import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

export interface Field {
    name: string;
    type: string;
    isUnique: boolean;
    isNullable: boolean;
    isForeign: boolean;
    references?: string;
}

export interface ModuleSchema {
    name: string;
    fields: Field[];
    template?: string;
}

export class ModuleGenerator {
    private workspaceRoot: string | undefined;

    constructor(private extensionPath: string) {
        this.workspaceRoot = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
    }

    public async generate(schema: ModuleSchema) {
        if (!this.workspaceRoot) {
            throw new Error('No workspace folder open.');
        }
        if (!schema.name || !schema.name.trim()) {
            throw new Error('Module name cannot be empty.');
        }

        let finalSchema: ModuleSchema = { ...schema, name: schema.name.trim() };

        if (schema.template && schema.template !== 'custom') {
            finalSchema = this.getTemplateSchema(schema.template, schema.name.trim());
        }

        await this.generateModel(finalSchema);
        await this.generateMigration(finalSchema);
        await this.generateController(finalSchema);
        await this.generateRequest(finalSchema);
        await this.generateFactory(finalSchema);
        await this.generateSeeder(finalSchema);
        await this.generateViews(finalSchema);
        await this.appendRoutes(finalSchema);

        vscode.window.showInformationMessage(
            `Module "${finalSchema.name}" generated successfully! Run: php artisan migrate`
        );
    }

    private getTemplateSchema(template: string, name: string): ModuleSchema {
        const templates: Record<string, Field[]> = {
            inventory: [
                { name: 'product_id', type: 'foreignId', isUnique: false, isNullable: false, isForeign: true },
                { name: 'quantity', type: 'integer', isUnique: false, isNullable: false, isForeign: false },
                { name: 'type', type: 'string', isUnique: false, isNullable: false, isForeign: false },
                { name: 'notes', type: 'text', isUnique: false, isNullable: true, isForeign: false },
            ],
            delivery: [
                { name: 'order_id', type: 'foreignId', isUnique: false, isNullable: false, isForeign: true },
                { name: 'status', type: 'string', isUnique: false, isNullable: false, isForeign: false },
                { name: 'tracking_number', type: 'string', isUnique: true, isNullable: false, isForeign: false },
                { name: 'delivered_at', type: 'date', isUnique: false, isNullable: true, isForeign: false },
            ],
            crm: [
                { name: 'cliente_id', type: 'foreignId', isUnique: false, isNullable: false, isForeign: true },
                { name: 'nombre', type: 'string', isUnique: false, isNullable: false, isForeign: false },
                { name: 'email', type: 'string', isUnique: true, isNullable: true, isForeign: false },
                { name: 'estado', type: 'string', isUnique: false, isNullable: false, isForeign: false },
                { name: 'notas', type: 'text', isUnique: false, isNullable: true, isForeign: false },
            ],
        };

        return {
            name: name || this.toPascalCase(template),
            fields: templates[template] ?? [],
            template,
        };
    }

    // ── Model ────────────────────────────────────────────────────────────────

    private async generateModel(schema: ModuleSchema) {
        const stub = this.getStub('model.stub');
        const fillable = schema.fields.map(f => `'${f.name}'`).join(',\n        ');

        const imports = schema.fields
            .filter(f => f.isForeign)
            .map(f => `use App\\Models\\${this.toPascalCase(f.name.replace('_id', ''))};`)
            .join('\n');

        const relationships = schema.fields
            .filter(f => f.isForeign)
            .map(f => {
                const rel = f.name.replace('_id', '');
                const model = this.toPascalCase(rel);
                return `\n    public function ${rel}()\n    {\n        return $this->belongsTo(${model}::class);\n    }`;
            })
            .join('\n');

        const content = stub
            .replace(/{{modelName}}/g, schema.name)
            .replace(/{{imports}}/g, imports)
            .replace(/{{fillable}}/g, fillable)
            .replace(/{{relationships}}/g, relationships);

        this.writeFile(`app/Models/${schema.name}.php`, content);
    }

    // ── Migration ────────────────────────────────────────────────────────────

    private async generateMigration(schema: ModuleSchema) {
        const timestamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
        const tableName = this.pluralize(schema.name.toLowerCase());
        const fileName = `${timestamp}_create_${tableName}_table.php`;

        let fieldsSql = '';
        for (const f of schema.fields) {
            if (f.isForeign) {
                const ref = this.pluralize(f.name.replace('_id', ''));
                fieldsSql += `            $table->foreignId('${f.name}')->constrained('${ref}')->cascadeOnDelete();\n`;
            } else {
                let line = `$table->${f.type}('${f.name}')`;
                if (f.isUnique) { line += '->unique()'; }
                if (f.isNullable) { line += '->nullable()'; }
                fieldsSql += `            ${line};\n`;
            }
        }

        const content = `<?php

use Illuminate\\Database\\Migrations\\Migration;
use Illuminate\\Database\\Schema\\Blueprint;
use Illuminate\\Support\\Facades\\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('${tableName}', function (Blueprint $table) {
            $table->id();
${fieldsSql}            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('${tableName}');
    }
};
`;
        this.writeFile(`database/migrations/${fileName}`, content);
    }

    // ── Controller ───────────────────────────────────────────────────────────

    private async generateController(schema: ModuleSchema) {
        const stub = this.getStub('controller.stub');
        const varName = schema.name.toLowerCase();
        const varNamePlural = this.pluralize(varName);

        const validationRules = schema.fields.map(f => {
            const rules: string[] = [f.isNullable ? "'nullable'" : "'required'"];
            if (f.type === 'string') { rules.push("'string'", "'max:255'"); }
            if (f.type === 'integer') { rules.push("'integer'"); }
            if (f.type === 'date') { rules.push("'date'"); }
            if (f.type === 'boolean') { rules.push("'boolean'"); }
            if (f.isForeign) { rules.push("'integer'", `'exists:${this.pluralize(f.name.replace('_id', ''))},id'`); }
            if (f.isUnique) { rules.push(`'unique:${varNamePlural},${f.name}'`); }
            return `'${f.name}' => [${rules.join(', ')}]`;
        }).join(',\n            ');

        const content = stub
            .replace(/{{modelName}}/g, schema.name)
            .replace(/{{variableName}}/g, varName)
            .replace(/{{variableNamePlural}}/g, varNamePlural)
            .replace(/{{viewPath}}/g, varNamePlural)
            .replace(/{{routePrefix}}/g, varNamePlural)
            .replace(/{{validationRules}}/g, validationRules);

        this.writeFile(`app/Http/Controllers/${schema.name}Controller.php`, content);
    }

    // ── FormRequest ──────────────────────────────────────────────────────────

    private async generateRequest(schema: ModuleSchema) {
        const stub = this.getStub('request.stub');
        const varNamePlural = this.pluralize(schema.name.toLowerCase());

        const rules = schema.fields.map(f => {
            const r: string[] = [f.isNullable ? "'nullable'" : "'required'"];
            if (f.type === 'string') { r.push("'string'", "'max:255'"); }
            if (f.type === 'integer') { r.push("'integer'"); }
            if (f.type === 'date') { r.push("'date'"); }
            if (f.type === 'boolean') { r.push("'boolean'"); }
            if (f.isForeign) { r.push("'integer'", `'exists:${this.pluralize(f.name.replace('_id', ''))},id'`); }
            if (f.isUnique) { r.push(`'unique:${varNamePlural},${f.name}'`); }
            return `            '${f.name}' => [${r.join(', ')}]`;
        }).join(',\n');

        const content = stub
            .replace(/{{modelName}}/g, schema.name)
            .replace(/{{rules}}/g, rules);

        this.writeFile(`app/Http/Requests/${schema.name}Request.php`, content);
    }

    // ── Factory ──────────────────────────────────────────────────────────────

    private async generateFactory(schema: ModuleSchema) {
        const stub = this.getStub('factory.stub');

        const definition = schema.fields.map(f => {
            let faker = "fake()->word()";
            if (f.name.includes('name') || f.name.includes('nombre')) { faker = "fake()->name()"; }
            if (f.name.includes('email') || f.name.includes('correo')) { faker = "fake()->safeEmail()"; }
            if (f.name.includes('phone') || f.name.includes('telefono')) { faker = "fake()->phoneNumber()"; }
            if (f.name.includes('address') || f.name.includes('direccion')) { faker = "fake()->address()"; }
            if (f.name.includes('description') || f.name.includes('descripcion') || f.name.includes('notes') || f.name.includes('notas')) { faker = "fake()->sentence()"; }
            if (f.name.endsWith('_id')) { faker = "1"; }
            if (f.type === 'integer') { faker = "fake()->numberBetween(1, 1000)"; }
            if (f.type === 'date') { faker = "fake()->date()"; }
            if (f.type === 'boolean') { faker = "fake()->boolean()"; }
            if (f.type === 'text') { faker = "fake()->paragraph()"; }
            return `            '${f.name}' => ${faker}`;
        }).join(',\n');

        const content = stub
            .replace(/{{modelName}}/g, schema.name)
            .replace(/{{definition}}/g, definition);

        this.writeFile(`database/factories/${schema.name}Factory.php`, content);
    }

    // ── Seeder ───────────────────────────────────────────────────────────────

    private async generateSeeder(schema: ModuleSchema) {
        const stub = this.getStub('seeder.stub');
        const content = stub.replace(/{{modelName}}/g, schema.name);
        this.writeFile(`database/seeders/${schema.name}Seeder.php`, content);
    }

    // ── Views ────────────────────────────────────────────────────────────────

    private async generateViews(schema: ModuleSchema) {
        const varName = schema.name.toLowerCase();
        const varNamePlural = this.pluralize(varName);

        // index
        const indexStub = this.getStub('view_index.stub');
        const headers = schema.fields
            .map(f => `<th class="py-3 px-4 font-semibold text-sm text-gray-700 dark:text-gray-300">${this.toPascalCase(f.name)}</th>`)
            .join('\n                                ');
        const body = schema.fields
            .map(f => `<td class="py-3 px-4 text-sm text-gray-600 dark:text-gray-400">{{ $${varName}->${f.name} }}</td>`)
            .join('\n                                ');

        const indexContent = indexStub
            .replace(/{{modelName}}/g, schema.name)
            .replace(/{{modelNamePlural}}/g, this.toPascalCase(varNamePlural))
            .replace(/{{variableName}}/g, varName)
            .replace(/{{variableNamePlural}}/g, varNamePlural)
            .replace(/{{routePrefix}}/g, varNamePlural)
            .replace(/{{tableHeaders}}/g, headers)
            .replace(/{{tableBody}}/g, body);

        this.writeFile(`resources/views/${varNamePlural}/index.blade.php`, indexContent);

        // create
        const createStub = this.getStub('view_create.stub');
        const createFields = this.buildFormFields(schema.fields, varName);
        const createContent = createStub
            .replace(/{{modelName}}/g, schema.name)
            .replace(/{{routePrefix}}/g, varNamePlural)
            .replace(/{{formFields}}/g, createFields);

        this.writeFile(`resources/views/${varNamePlural}/create.blade.php`, createContent);

        // edit
        const editStub = this.getStub('view_edit.stub');
        const editFields = this.buildFormFields(schema.fields, varName, true);
        const editContent = editStub
            .replace(/{{modelName}}/g, schema.name)
            .replace(/{{variableName}}/g, varName)
            .replace(/{{routePrefix}}/g, varNamePlural)
            .replace(/{{formFields}}/g, editFields);

        this.writeFile(`resources/views/${varNamePlural}/edit.blade.php`, editContent);
    }

    private buildFormFields(fields: Field[], varName: string, withOld = false): string {
        return fields.map(f => {
            const label = this.toPascalCase(f.name);
            const oldVal = withOld
                ? `{{ old('${f.name}', $${varName}->${f.name}) }}`
                : `{{ old('${f.name}') }}`;

            if (f.type === 'text') {
                return `                <div>
                    <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">${label}</label>
                    <textarea name="${f.name}" rows="3" class="w-full rounded-md border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"${f.isNullable ? '' : ' required'}>${oldVal}</textarea>
                    @error('${f.name}') <p class="mt-1 text-sm text-red-600">{{ $message }}</p> @enderror
                </div>`;
            }

            if (f.type === 'boolean') {
                const checked = withOld
                    ? `{{ old('${f.name}', $${varName}->${f.name}) ? 'checked' : '' }}`
                    : `{{ old('${f.name}') ? 'checked' : '' }}`;
                return `                <div class="flex items-center gap-2">
                    <input type="checkbox" name="${f.name}" id="${f.name}" value="1" ${checked} class="rounded border-gray-300 text-indigo-600 shadow-sm focus:ring-indigo-500">
                    <label for="${f.name}" class="text-sm font-medium text-gray-700 dark:text-gray-300">${label}</label>
                    @error('${f.name}') <p class="mt-1 text-sm text-red-600">{{ $message }}</p> @enderror
                </div>`;
            }

            const inputType = f.type === 'date' ? 'date' : f.type === 'integer' || f.isForeign ? 'number' : 'text';
            return `                <div>
                    <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">${label}</label>
                    <input type="${inputType}" name="${f.name}" value="${oldVal}" class="w-full rounded-md border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"${f.isNullable ? '' : ' required'}>
                    @error('${f.name}') <p class="mt-1 text-sm text-red-600">{{ $message }}</p> @enderror
                </div>`;
        }).join('\n\n');
    }

    // ── Routes ───────────────────────────────────────────────────────────────

    private async appendRoutes(schema: ModuleSchema) {
        const routePath = path.join(this.workspaceRoot!, 'routes/web.php');
        if (!fs.existsSync(routePath)) { return; }

        const content = fs.readFileSync(routePath, 'utf8');
        const controllerClass = `${schema.name}Controller`;
        if (content.includes(controllerClass)) { return; }

        const routeEntry = `\nuse App\\Http\\Controllers\\${controllerClass};\nRoute::resource('${this.pluralize(schema.name.toLowerCase())}', ${controllerClass}::class);\n`;
        fs.appendFileSync(routePath, routeEntry);
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private getStub(fileName: string): string {
        const stubPath = path.join(this.extensionPath, 'stubs', fileName);
        if (!fs.existsSync(stubPath)) {
            throw new Error(`Stub not found: ${fileName}`);
        }
        return fs.readFileSync(stubPath, 'utf8');
    }

    private writeFile(relativePath: string, content: string) {
        const targetPath = path.join(this.workspaceRoot!, relativePath);
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, content, 'utf8');
    }

    private pluralize(name: string): string {
        if (name.endsWith('ies')) { return name; }
        if (name.endsWith('y')) { return name.slice(0, -1) + 'ies'; }
        if (name.endsWith('s') || name.endsWith('x') || name.endsWith('z')) { return name + 'es'; }
        return name + 's';
    }

    private toPascalCase(str: string): string {
        return str.replace(/(^\w|_\w)/g, m => m.replace('_', '').toUpperCase());
    }
}
