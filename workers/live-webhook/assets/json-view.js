function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function branch(value, key, comma, depth, budget) {
  if (--budget.remaining < 0 || depth > 60) throw Error('JSON tree limit exceeded');
  const row = element('div');
  if (key !== undefined) row.append(element('span', JSON.stringify(key), 'json-key'), ': ');
  if (value === null || typeof value !== 'object') {
    const type = value === null ? 'null' : typeof value;
    row.append(element('span', JSON.stringify(value), 'json-' + type), comma);
    return row;
  }

  const array = Array.isArray(value);
  const entries = Object.entries(value);
  const [start, end] = array ? ['[', ']'] : ['{', '}'];
  if (!entries.length) {
    row.append(start + end + comma);
    return row;
  }

  const details = element('details');
  details.open = depth < 4;
  const summary = element('summary');
  const count = entries.length;
  const noun = array ? 'item' : 'key';
  summary.append(...row.childNodes, start, element('span', ` ${count} ${noun}${count === 1 ? '' : 's'} ${end}${comma}`, 'json-count'));
  const children = element('div', undefined, 'json-children');
  entries.forEach(([name, child], index) => {
    children.append(branch(child, array ? undefined : name, index < count - 1 ? ',' : '', depth + 1, budget));
  });
  details.append(summary, children, element('div', end + comma));
  return details;
}

export function jsonView(text, label) {
  const raw = element('pre', text);
  const tree = element('div', undefined, 'json-tree');
  try {
    const value = JSON.parse(text);
    tree.append(branch(value, undefined, '', 0, { remaining: 3000 }));
    raw.textContent = JSON.stringify(value, null, 2);
  } catch {
    return raw;
  }

  tree.tabIndex = 0;
  tree.setAttribute('role', 'region');
  tree.setAttribute('aria-label', label + ' JSON tree');
  raw.hidden = true;
  const toggle = element('button', 'Show raw');
  toggle.type = 'button';
  const folds = tree.querySelectorAll('details');
  const actions = element('div', undefined, 'actions json-actions');
  actions.append(toggle);
  for (const [open, name] of [[true, 'Expand all'], [false, 'Collapse all']]) {
    if (!folds.length) break;
    const button = element('button', name);
    button.type = 'button';
    button.onclick = () => { for (const fold of folds) fold.open = open; };
    actions.append(button);
  }
  toggle.onclick = () => {
    raw.hidden = !raw.hidden;
    tree.hidden = !raw.hidden;
    toggle.textContent = raw.hidden ? 'Show raw' : 'Show tree';
    for (const control of actions.children) if (control !== toggle) control.hidden = !raw.hidden;
  };

  const root = element('div');
  root.append(actions, tree, raw);
  return root;
}
