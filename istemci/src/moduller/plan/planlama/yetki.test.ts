import { describe, expect, it } from 'vitest';
import { MALIYET_ISLEMI, PLANLAMA_ISLEMI } from '../planlama-menusu.ts';
import { yerListesi } from './ayarlar/yerler.ts';
import { yetkiKur } from './yetki.ts';

describe('yetkiKur', () => {
  it('bayraklar ortak işlemlerden okunur', () => {
    const y = yetkiKur([PLANLAMA_ISLEMI, 'plan.yaz']);
    expect(y).toMatchObject({ planlamaOku: true, maliyetOku: false, planYaz: true, planCanliyaAl: false, calismaYazabilir: true });
  });

  it('çalışma yazma yalnız plan.yaz ister, Reçete ve Rota kayıt izni aranmaz (925 a; izinli ve reddedilen)', () => {
    expect(yetkiKur([PLANLAMA_ISLEMI, 'plan.yaz']).calismaYazabilir).toBe(true);
    expect(yetkiKur([PLANLAMA_ISLEMI, 'plan.kilitle']).calismaYazabilir).toBe(false);
  });

  it('maliyet yerleri maliyet okuması ister (izinli ve reddedilen); öteki yerler planlama okumasıyla görünür', () => {
    const yerler = (l: string[]) => yerListesi(yetkiKur(l as never).islemVar, '').flatMap((g) => g.yerler.map((y) => y.k));
    const para = ['maliyet', 'plan-maliyeti', 'gider']; const mudur = yerler([PLANLAMA_ISLEMI, MALIYET_ISLEMI]);
    expect(mudur).toEqual(expect.arrayContaining(para));
    expect(yerler([PLANLAMA_ISLEMI])).toEqual(mudur.filter((k) => !para.includes(k)));
  });
});
