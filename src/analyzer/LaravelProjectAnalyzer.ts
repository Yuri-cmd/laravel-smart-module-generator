import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

export interface ProjectStats {
    laravelVersion: string;
    stack: {
        filament: boolean;
        livewire: boolean;
        inertia: boolean;
        vue: boolean;
        react: boolean;
        sanctum: boolean;
        spatiePermission: boolean;
    };
    models: string[];
}

export class LaravelProjectAnalyzer {
    private workspaceRoot: string | undefined;

    constructor() {
        this.workspaceRoot = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
    }

    public async analyze(): Promise<ProjectStats | null> {
        if (!this.workspaceRoot) {
            return null;
        }

        const composerPath = path.join(this.workspaceRoot, 'composer.json');
        if (!fs.existsSync(composerPath)) {
            return null;
        }

        let composer: any;
        try {
            composer = JSON.parse(fs.readFileSync(composerPath, 'utf8'));
        } catch {
            return null;
        }

        const deps = { ...composer.require, ...composer['require-dev'] };
        const jsDeps = this.readJsDeps();

        const stats: ProjectStats = {
            laravelVersion: deps['laravel/framework'] || 'Unknown',
            stack: {
                filament: !!deps['filament/filament'],
                livewire: !!deps['livewire/livewire'],
                inertia: !!deps['inertiajs/inertia-laravel'],
                vue: !!jsDeps['vue'] || !!jsDeps['@inertiajs/vue3'],
                react: !!jsDeps['react'] || !!jsDeps['@inertiajs/react'],
                sanctum: !!deps['laravel/sanctum'],
                spatiePermission: !!deps['spatie/laravel-permission'],
            },
            models: await this.findModels(),
        };

        return stats;
    }

    private readJsDeps(): Record<string, string> {
        if (!this.workspaceRoot) { return {}; }
        const packageJsonPath = path.join(this.workspaceRoot, 'package.json');
        if (!fs.existsSync(packageJsonPath)) { return {}; }
        try {
            const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
            return { ...pkg.dependencies, ...pkg.devDependencies };
        } catch {
            return {};
        }
    }

    private async findModels(): Promise<string[]> {
        if (!this.workspaceRoot) { return []; }
        const modelsPath = path.join(this.workspaceRoot, 'app/Models');
        if (!fs.existsSync(modelsPath)) { return []; }
        return fs.readdirSync(modelsPath)
            .filter(f => f.endsWith('.php'))
            .map(f => f.replace('.php', ''));
    }
}
