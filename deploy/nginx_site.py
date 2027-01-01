"""nginx_site.py <nginx folder> <host> <snippet> find|add|off
Finds the server blocks for a host that serve a folder. Prints <file> TAB <folder> for each.
"add" puts "include <snippet>;" at the top of those blocks, once. "off" takes that line out again."""
import glob, os, re, sys
folder, host, snip, what = sys.argv[1:]
line, hits = f'\n    include {snip};', []
paths = glob.glob(folder + '/sites-enabled/*') + glob.glob(folder + '/conf.d/*.conf') + [folder + '/nginx.conf']
for f in sorted({os.path.realpath(p) for p in paths if os.path.isfile(p)}):
    text = new = open(f, errors='surrogateescape').read()
    clean = re.sub(r'#[^\n]*', lambda m: ' ' * len(m[0]), text)   # comments blanked out, same length
    for m in reversed(list(re.finditer(r'\bserver\s*\{', clean))):
        i, depth = m.end(), 1
        while i < len(clean) and depth:
            depth += {'{': 1, '}': -1}.get(clean[i], 0); i += 1
        body = clean[m.end():i - 1]
        names = ' '.join(re.findall(r'\bserver_name\s+([^;]+);', body)).split()
        top = re.sub(r'\{[^{}]*\}', ' ', body)                    # the block's own root, not a location's
        root = re.search(r'\broot\s+([^;]+);', top)
        if host in names and (root or re.search(r'proxy_pass\s+http://(?:localhost|127\.0\.0\.1):3000', body)):
            hits.append((f, root[1].strip().strip('"\'').rstrip('/') if root else '@express'))
            if what == 'add' and snip not in body: new = new[:m.end()] + line + new[m.end():]
    if what == 'off': new = new.replace(line, '')
    if new != text: open(f, 'w', errors='surrogateescape').write(new)
for f, r in dict.fromkeys(hits): print(f + '\t' + r)
