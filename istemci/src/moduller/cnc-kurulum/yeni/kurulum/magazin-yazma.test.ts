import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CncYetkisi } from '../veri.ts';
import * as indir from '../indir.ts';
import { durumKur, state } from '../depo.ts';
import { PR, PS, prKaynak, prStep } from '../hesap/hazirlik.ts';
import { machine, magaziniYaz, toolLib } from '../secici.ts';
import { csvMetni, exportJSON, kurulumKartiHtml, ONERI_NOTU, rowsForExport } from './disa-aktarim.ts';
import { hazirlikFormuHtml } from './hazirlik-yazdir.ts';
import { rowDefs } from './satirlar.ts';
import { prAccAll, prConfirm, prEnter, PU } from './hazirlik-eylem.ts';
import { isaretle, isaretlemeyiKur } from './secim.ts';
import { baglantiKur } from '../veri.ts';
import { KayitYazici } from '../kayit.ts';
import '../hesap/gkod.ts';

vi.mock('../sahne/Sahne.tsx', () => ({ Sahne: () => null, cizimModu: () => '2b', useCizimModu: () => '2b' }));

// 4957: girilmemiş magazin yalnız öneridir; kişinin seçtiği ya da onayladığı cep magazini kayda yazar.
const yazilan = (): string[] | undefined => state.tools[machine().id];
const adimaGit = (g: string): void => { prEnter(); PR.at = PR.seq.findIndex((s) => s.g === g); };
beforeEach(() => { durumKur(null, null); PU.flash = null; prEnter(); });
afterEach(() => { isaretlemeyiKur(false); baglantiKur(null); PU.flash = null; });

it('bakmak magazini yazmaz', () => {
  adimaGit('tools');
  prStep(PR.seq[PR.at]);
  expect(yazilan()).toBeUndefined();
});

it('Kurulum çarkında cep değiştirince magazin kişinin takımıyla yazılır', () => {
  const cep = rowDefs().find((d) => d.key === 'T3');
  const takim = toolLib(machine()).find((t) => t.id !== 'empty' && cep?.type === 'single' && t.id !== cep.get())!;
  if (cep?.type === 'single') cep.set(takim.id);
  expect(yazilan()?.[2]).toBe(takim.id);
});

it('Hazırlık çarkında cep değiştirince magazin kişinin takımıyla yazılır', () => {
  adimaGit('tools');
  const adim = prStep(PR.seq[PR.at]);
  if (adim?.kind !== 'single') throw new Error('takım adımı tek seçimlidir');
  const takim = adim.opts.find((o) => o.id !== adim.get() && o.id !== 'empty')!;
  adim.set(takim.id);
  expect(yazilan()?.[adim.pk ?? 0]).toBe(takim.id);
});

it('Kurulum\'da cep onaylanınca magazin yazılır; başka adımın onayı yazmaz', () => {
  const yetki = { yazabilir: true, saltOnay: false } as CncYetkisi;
  const emir = JSON.stringify({ id: 7, uretimEmriId: 3, emirNo: 'UE-ORN-1' });
  const yazici = new KayitYazici({ isle: async () => ({}), yazabilir: true, maliyetGorur: false, onek: 'cnc-kurulum-motoru.', emirAnahtari: 'cnc-kurulum-motoru.emir', uyar: () => undefined }, { 'cnc-kurulum-motoru.emir': { deger: emir, surum: 1 } });
  baglantiKur({ yetki, isle: async () => ({}), yazici });
  isaretlemeyiKur(true);
  isaretle('machine');
  expect(yazilan()).toBeUndefined();
  isaretle('T1');
  expect(yazilan()?.length).toBe(machine().pockets);
});

it('Hazırlık\'ta takım adımı onaylanınca magazin yazılır', () => {
  adimaGit('tools');
  prConfirm();
  expect(yazilan()?.length).toBe(machine().pockets);
});

it('bekleyenleri onayla magazini yazar, girilmemiş program adımını onaylamaz', () => {
  prAccAll();
  expect(yazilan()?.length).toBe(machine().pockets);
  expect(PS().done['fixture']).toBeTruthy();
  expect(PS().done['prog']).toBeUndefined();
});

it('program girilmemişken onay dosya ister, adımı onaylamaz', () => {
  adimaGit('prog');
  expect(prKaynak()).toBeNull();
  expect(prConfirm()).toBe('dosya');
  expect(PS().done['prog']).toBeUndefined();
});

it('girilmemiş magazinin takımları kart, form ve CSV\'de öneri diye yazılır', () => {
  const ciktilar = () => [csvMetni(rowsForExport(), '01.01.2026'), kurulumKartiHtml(rowsForExport(), '01.01.2026'), hazirlikFormuHtml('01.01.2026')].map((c) => c.includes(ONERI_NOTU));
  expect(ciktilar()).toEqual([true, true, true]);
  magaziniYaz();
  expect(ciktilar()).toEqual([false, false, false]);
});

it('JSON çıktısı magazinin girilip girilmediğini taşır', () => {
  const yaz = vi.spyOn(indir, 'download').mockImplementation(() => undefined);
  exportJSON();
  magaziniYaz();
  exportJSON();
  expect(yaz.mock.calls.map((c) => (JSON.parse(c[1] as string) as { magazinGirildi: boolean }).magazinGirildi)).toEqual([false, true]);
  yaz.mockRestore();
});
