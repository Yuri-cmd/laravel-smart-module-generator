import * as vscode from 'vscode';
import { LaravelProjectAnalyzer } from './analyzer/LaravelProjectAnalyzer';
import { GeneratorWebview } from './ui/GeneratorWebview';
import { ModuleGenerator, ModuleSchema } from './generator/ModuleGenerator';

export function activate(context: vscode.ExtensionContext) {
    const analyzer = new LaravelProjectAnalyzer();
    const generator = new ModuleGenerator(context.extensionPath);

    const openUiDisposable = vscode.commands.registerCommand(
        'laravel-smart-module-generator.generateModule',
        async () => {
            const stats = await analyzer.analyze();
            if (!stats) {
                vscode.window.showErrorMessage('No Laravel project detected in the current workspace.');
                return;
            }
            GeneratorWebview.show(context, stats);
        }
    );

    const doGenerateDisposable = vscode.commands.registerCommand(
        'laravel-smart-module-generator.doGenerate',
        async (schema: ModuleSchema & { template?: string }) => {
            try {
                await generator.generate(schema);
            } catch (error: any) {
                vscode.window.showErrorMessage(`Error generating module: ${error.message}`);
            }
        }
    );

    context.subscriptions.push(openUiDisposable, doGenerateDisposable);
}

export function deactivate() {}
