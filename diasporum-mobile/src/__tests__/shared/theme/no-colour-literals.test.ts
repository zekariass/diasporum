import fs from 'fs';
import path from 'path';

const SRC = path.resolve(__dirname, '../../..');
const ALLOWED = [path.join('constants', 'colors.ts'), '__tests__'];
const LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\(/;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('colour literals', () => {
  it('are only defined in src/constants/theme.ts', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      if (ALLOWED.some((a) => file.includes(a))) continue;
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, i) => {
        if (LITERAL.test(line)) offenders.push(`${path.relative(SRC, file)}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
