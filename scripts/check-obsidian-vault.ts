import fs from 'node:fs';
import path from 'node:path';

/**
 * Verificador Automático de Integridad de Bóveda Obsidian
 * Comprueba que cada enlace [[Ruta/Nota|Alias]] exista físicamente en el proyecto (cero enlaces rotos).
 */
function collectMarkdownFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git', '.obsidian'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectMarkdownFiles(full, acc);
    } else if (entry.name.endsWith('.md')) {
      acc.push(full);
    }
  }
  return acc;
}

function main() {
  const root = process.cwd();
  const mdFiles = collectMarkdownFiles(root);
  const wikiLinkRegex = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;

  let totalLinks = 0;
  const broken: string[] = [];

  for (const file of mdFiles) {
    const content = fs.readFileSync(file, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = wikiLinkRegex.exec(content)) !== null) {
      totalLinks += 1;
      const targetRel = match[1].trim();
      const candidateRoot = path.resolve(root, targetRel.endsWith('.md') ? targetRel : `${targetRel}.md`);
      const candidateLocal = path.resolve(
        path.dirname(file),
        targetRel.endsWith('.md') ? targetRel : `${targetRel}.md`
      );
      if (!fs.existsSync(candidateRoot) && !fs.existsSync(candidateLocal)) {
        broken.push(`${path.relative(root, file)} -> [[${targetRel}]]`);
      }
    }
  }

  if (broken.length > 0) {
    console.error('❌ Enlaces rotos detectados en bóveda Obsidian:');
    broken.forEach((b) => console.error(`   - ${b}`));
    process.exit(1);
  }

  console.log(`✅ Bóveda Obsidian verificada: ${mdFiles.length} notas Markdown, ${totalLinks} WikiLinks válidos, 0 enlaces rotos.`);
}

main();
