import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter()
		})
	],
	// packages/core をそのまま TS のまま参照する
	resolve: {
		alias: {
			'@jreast/core': path.resolve('../packages/core/src')
		}
	},
	// LAN / m1.local（Bonjour）からも開けるようにする
	server: {
		host: true,
		fs: { allow: ['..'] },
		port: 5174,
		allowedHosts: ['m1.local', '.local', 'localhost']
	},
	preview: {
		host: true,
		port: 4173,
		allowedHosts: ['m1.local', '.local', 'localhost']
	}
});
