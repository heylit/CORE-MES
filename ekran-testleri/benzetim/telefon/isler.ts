import type { Page } from '@playwright/test';
import { bekleGorunsun, dugme, sayfaAc, tikla } from '../tiklama/ekran.ts';
import type { Hesap } from '../../hesaplar.ts';
import { Terminal } from '../tiklama/terminal.ts';

// Telefonda her gün yapılan işler. `olc` her durakta ekranı ölçer; `gorunsun` kaydırmadan görülmesi gerekenlerdir (ad -> seçici).
export type Durak = (ad: string, gorunsun?: Readonly<Record<string, string>>) => Promise<void>;
export interface TelefonIsi { ad: string; hesap: Hesap; kos(sayfa: Page, durak: Durak): Promise<void> }

// Yatık telefonda büyük sayaç solda kayar; aynı sayı alttaki şeritte, Üretim adımında durur (5114). Başlamamış işte o adım sayı değil durum yazar.
const URETIM_ADIMI = '.tc-akis [data-adim="uretim"] small';
const SAYAC = { 'iyi parça sayısı': `.tc-sp-sayi, ${URETIM_ADIMI}` } as const;
const SAYARKEN = { 'iyi parça sayısı': `.tc-sp-sayi, ${URETIM_ADIMI}:text-matches("^[0-9.]+ / ")`, 'İyi +1 düğmesi': 'button[aria-label^="İyi +1"], button:has-text("İyi +1")' } as const;

export const ISLER: readonly TelefonIsi[] = [
  {
    ad: 'say', hesap: 'ornek.operator1',
    async kos(sayfa, durak) {
      const t = new Terminal(sayfa);
      await t.ac();
      await durak('terminal', SAYAC);
      await t.calistir();
      await durak('çalışıyor', SAYARKEN);
      await t.iyiArti();
      await tikla('Toplu giriş', dugme(sayfa, /^Toplu giriş/));
      await bekleGorunsun('Toplu giriş penceresi', sayfa.getByRole('dialog', { name: 'Toplu giriş' }));
      await durak('toplu giriş');
    },
  },
  {
    ad: 'mal-kabul', hesap: 'ornek.depo',
    async kos(sayfa, durak) {
      await sayfaAc(sayfa, '/stok');
      await tikla('Mal kabul', dugme(sayfa, 'Mal kabul'));
      await bekleGorunsun('Kabul et', sayfa.getByRole('dialog').getByRole('button', { name: 'Kabul et', exact: true }));
      await durak('form');
    },
  },
  {
    ad: 'malzeme-istegi', hesap: 'ornek.depo',
    async kos(sayfa, durak) {
      await sayfaAc(sayfa, '/stok?pencere=istekler');
      const p = await bekleGorunsun('Malzeme istekleri', sayfa.getByRole('dialog', { name: 'Malzeme istekleri' }));
      await bekleGorunsun('Bekleyen istekler', p.getByText('Bekleyen istekler'));
      await durak('liste');
    },
  },
  {
    ad: 'onay', hesap: 'ornek.mudur',
    async kos(sayfa, durak) {
      await sayfaAc(sayfa, '/onaylar');
      await bekleGorunsun('Bekleyen onaylar', sayfa.getByText('Bekleyen onaylar'));
      await durak('liste');
    },
  },
];
