// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import stylelint from 'stylelint';

const KONFIG = {
  plugins: ['./stylelint-dugme-rengi.js'],
  rules: { 'tmi/dugme-rengi-korunur': true },
};
const ihlaller = async (code: string) => {
  const { results } = await stylelint.lint({ code, config: KONFIG, configBasedir: process.cwd() });
  return (results[0]?.warnings ?? []).map((u) => u.text);
};

describe('ortak düğmenin yazı rengi korunur (stylelint tmi/dugme-rengi-korunur, 4572)', () => {
  it('ekran kökünde ortak düğmeyi dışlamayan font/renk sıfırlaması yakalanır', async () => {
    expect(await ihlaller('.kok button, .kok input { font: inherit; color: inherit; }')).toHaveLength(1);
    expect(await ihlaller('.kok button { color: inherit; }')).toHaveLength(1);
  });

  it('depo ayarı (stylelint.config.js) kuralı açar: lint:css 4572 öncesi satın alma kökü için kırılır', async () => {
    const { results } = await stylelint.lint({
      code: '.sa-kok button, .sa-kok input{ font:inherit; color:inherit; }',
      configFile: join(process.cwd(), 'stylelint.config.js'),
      codeFilename: join(process.cwd(), 'istemci', 'src', 'ornek.css'),
    });
    expect((results[0]?.warnings ?? []).map((u) => u.rule)).toContain('tmi/dugme-rengi-korunur');
  });

  it('ortak düğmeyi dışlayan sıfırlama ve ham düğmeye özel stil geçer', async () => {
    expect(await ihlaller('.kok button:not(:where(.tc-dugme)) { color: inherit; }')).toEqual([]);
    expect(await ihlaller('.sekme button { color: inherit; border: 0; }')).toEqual([]);
  });
});
