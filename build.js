const esbuild = require('esbuild');
const path = require('path');
const fs = require('fs');


const nodes = [
    'nodes/MidscenePC/MidscenePC.node.ts',
    'nodes/MidsceneBrowser/MidsceneBrowser.node.ts',
];

async function build() {
    try {
        // Clean up node-screenshots*.node files in nodes directory
        const nodesDir = 'nodes';
        if (fs.existsSync(nodesDir)) {
            fs.readdirSync(nodesDir).forEach(file => {
                if (file.startsWith('node-screenshots') && file.endsWith('.node')) {
                    fs.unlinkSync(path.join(nodesDir, file));
                    console.log(`Deleted ${path.join(nodesDir, file)}`);
                }
            });
        }

        await esbuild.build({
            entryPoints: [...nodes],
            bundle: true,
            platform: 'node',
            target: 'node16',
            outdir: 'dist',
            // Maintain directory structure roughly or map explicit outputs
            // n8n expects dist/nodes/MidscenePC/MidscenePC.node.js
            // esbuild with entryPoints preserves relative paths if using outbase?
            outbase: '.', 
            external: [
                'n8n-workflow',
                'n8n-core',
                // Keep 'vm' and 'path' external as they are node built-ins
                // esbuild 'platform: node' handles built-ins mostly, but being explicit helps
            ],
	        loader: {
                '.node': 'file',
            },
            sourcemap: false,
            minify: false,
            format: 'cjs',
            legalComments: 'none',
        });


        // Manual copy for libnut (dynamic require bypasses esbuild)
        // Target: dist/nodes/MidscenePC/build/Release/libnut.node
        let libnutSource;
        try {
             // Try to find it relative to klib-midscene-pc, which we know depends on it
             const klibPkg = require.resolve('klib-midscene-pc/package.json');
             const klibDir = path.dirname(klibPkg);
             // Use a relative path from klib-midscene-pc's node_modules if flattened, or standard resolution
             // Since pnpm isolates, we might need to rely on the fact we saw it in .pnpm
             
             // Strategy 1: Attempt standard resolution (might fail if not hoisted)
             // Strategy 2: Hardcode the verified path we found in the previous step
             // The verified path was: node_modules/.pnpm/@nut-tree-fork+libnut-linux@2.7.5/node_modules/@nut-tree-fork/libnut-linux/build/Release/libnut.node
             // But we want to be dynamic if possible.
             
             // Let's try to resolve it from the context of where it's actually used
             libnutSource = require.resolve('@nut-tree-fork/libnut-linux', { paths: [klibDir] });
              // verify this is the index.js, then get the binary
             const libnutPkgDir = path.dirname(libnutSource);
             libnutSource = path.join(libnutPkgDir, 'build/Release/libnut.node');

        } catch (e) {
            console.log('Dynamic resolve failed, trying known locations...');
            // Fallbacks for pnpm structure
            const candidates = [
                'node_modules/.pnpm/@nut-tree-fork+libnut-linux@2.7.5/node_modules/@nut-tree-fork/libnut-linux/build/Release/libnut.node',
                'node_modules/@nut-tree-fork/libnut-linux/build/Release/libnut.node'
            ];
            
            libnutSource = candidates.find(p => fs.existsSync(p));
            
            if (!libnutSource) {
                 console.error('Could not resolve @nut-tree-fork/libnut-linux', e);
                 // Assign a default for the error message
                 libnutSource = candidates[0];
            }
        }

        const libnutDir = 'dist/nodes/';
        
        if (fs.existsSync(libnutSource)) {
            // Copy to dist (relative to bundle)
            fs.mkdirSync(libnutDir, { recursive: true });
            fs.copyFileSync(libnutSource, path.join(libnutDir, 'libnut.node'));
            console.log(`Copied libnut.node from ${libnutSource} to dist and root`);
        } else {
            console.error('Error: libnut.node source not found at ' + libnutSource);
            process.exit(1);
        }

        // Manual copy for gui.node
        // Target: dist/nodes/gui.node (relative to bundle execution context)
        const guiSource = 'node_modules/.pnpm/gui@0.15.6/node_modules/gui/gui.node';
        const guiTargetDir = 'dist/nodes';
        if (fs.existsSync(guiSource)) {
             fs.mkdirSync(guiTargetDir, { recursive: true });
             fs.copyFileSync(guiSource, path.join(guiTargetDir, 'gui.node'));
             console.log('Copied gui.node');
        } else {
             console.warn('Warning: gui.node source not found at ' + guiSource);
        }
        fs.rmSync('dist/*.node', { recursive: false, force: true });

        console.log('Build complete');
    } catch (e) {
        console.error('Build failed', e);
        process.exit(1);
    }
}

build();
