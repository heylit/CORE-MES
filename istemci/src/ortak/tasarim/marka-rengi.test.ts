// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import stylelint from 'stylelint';

const KONFIG = {
  plugins: ['./stylelint-marka-uyari.js'],
  rules: { 'tmi/marka-uyari-ayri': true },
};
const ihlaller = async (code: string) => {
  const { results } = await stylelint.lint({ code, config: KONFIG, configBasedir: process.cwd() });
  return (results[0]?.warnings ?? []).map((u) => u.text);
};

describe('marka rengi ve uyarı sarısı ayrı (stylelint tmi/marka-uyari-ayri)', () => {
  it('uyarı seçicisinde ve uyarı adlı özel özellikte --hazard yakalanır', async () => {
    expect(await ihlaller('.x-uyari { color: var(--hazard); }')).toHaveLength(1);
    expect(await ihlaller('.x[data-st="warn"] { color: var(--hazard-ink); }')).toHaveLength(1);
    expect(await ihlaller('.x { --k-ayar: var(--hazard); }')).toHaveLength(1);
    expect(await ihlaller('.x-uyari { color: var(--on-hazard); }')).toHaveLength(1);
  });

  it('depo ayarı (stylelint.config.js) kuralı açar: lint:css uyarı seçicisindeki --hazard için kırılır', async () => {
    const { results } = await stylelint.lint({
      code: '.x-uyari { color: var(--hazard); }',
      configFile: join(process.cwd(), 'stylelint.config.js'),
      codeFilename: join(process.cwd(), 'istemci', 'src', 'ornek.css'),
    });
    expect((results[0]?.warnings ?? []).map((u) => u.rule)).toContain('tmi/marka-uyari-ayri');
  });

  it('kelime sınırıyla eşler; odak, tema tanımı ve --uyari geçer', async () => {
    expect(await ihlaller('.x-flow { color: var(--hazard); }')).toEqual([]);
    expect(await ihlaller('.x-uyari:focus-visible { outline-color: var(--hazard); }')).toEqual([]);
    expect(await ihlaller('[data-theme="light"] { --x-uyari: var(--hazard); }')).toEqual([]);
    expect(await ihlaller('.x-uyari { color: var(--uyari); }')).toEqual([]);
  });
});
