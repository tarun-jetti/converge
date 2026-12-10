import type { JSONContent } from '@tiptap/react';

function renderInline(node: JSONContent): string {
  if (node.type === 'hardBreak') return '  \n';
  if (node.type === 'image') {
    const alt = String(node.attrs?.alt || '');
    const src = String(node.attrs?.src || '');
    return `![${alt}](${src})`;
  }
  if (node.type !== 'text') {
    return (node.content || []).map(renderInline).join('');
  }

  let text = node.text || '';
  for (const mark of node.marks || []) {
    switch (mark.type) {
      case 'code':
        text = `\`${text}\``;
        break;
      case 'bold':
        text = `**${text}**`;
        break;
      case 'italic':
        text = `*${text}*`;
        break;
      case 'strike':
        text = `~~${text}~~`;
        break;
      case 'link': {
        const href = String(mark.attrs?.href || '');
        text = `[${text}](${href})`;
        break;
      }
      default:
        break;
    }
  }
  return text;
}

function renderInlineChildren(node: JSONContent): string {
  return (node.content || []).map(renderInline).join('');
}

function renderList(node: JSONContent, ordered: boolean, indent = 0): string {
  const prefixPad = '  '.repeat(indent);
  return (node.content || [])
    .map((item, idx) => {
      const marker =
        item.type === 'taskItem'
          ? `- [${item.attrs?.checked ? 'x' : ' '}] `
          : ordered
            ? `${idx + 1}. `
            : '- ';

      const blocks = item.content || [];
      const firstLine = blocks[0] ? renderInlineChildren(blocks[0]) : '';
      const nested = blocks
        .slice(1)
        .map((child) => {
          if (child.type === 'bulletList') return renderList(child, false, indent + 1);
          if (child.type === 'orderedList') return renderList(child, true, indent + 1);
          if (child.type === 'taskList') return renderList(child, false, indent + 1);
          return `${prefixPad}  ${renderInlineChildren(child)}`;
        })
        .filter(Boolean)
        .join('\n');

      return nested ? `${prefixPad}${marker}${firstLine}\n${nested}` : `${prefixPad}${marker}${firstLine}`;
    })
    .join('\n');
}

function renderTable(node: JSONContent): string {
  const rows = (node.content || []).map((row) =>
    (row.content || []).map((cell) =>
      (cell.content || []).map(renderInlineChildren).join(' ').replace(/\|/g, '\\|').trim()
    )
  );
  if (rows.length === 0) return '';

  const header = rows[0];
  const separator = header.map(() => '---');
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...rows.slice(1).map((r) => `| ${r.join(' | ')} |`),
  ];
  return lines.join('\n');
}

export function tiptapJsonToMarkdown(doc: JSONContent): string {
  const blocks = doc.content || [];
  return blocks
    .map((node) => {
      switch (node.type) {
        case 'heading': {
          const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 1));
          return `${'#'.repeat(level)} ${renderInlineChildren(node)}`;
        }
        case 'paragraph':
          return renderInlineChildren(node);
        case 'blockquote':
          return (node.content || [])
            .map((child) => `> ${renderInlineChildren(child)}`)
            .join('\n');
        case 'codeBlock': {
          const lang = String(node.attrs?.language || '');
          const code = (node.content || []).map((c) => c.text || '').join('');
          return `\`\`\`${lang}\n${code}\n\`\`\``;
        }
        case 'bulletList':
          return renderList(node, false);
        case 'orderedList':
          return renderList(node, true);
        case 'taskList':
          return renderList(node, false);
        case 'horizontalRule':
          return '---';
        case 'image':
          return renderInline(node);
        case 'table':
          return renderTable(node);
        default:
          return renderInlineChildren(node);
      }
    })
    .filter((block) => block !== '')
    .join('\n\n')
    .trim();
}
