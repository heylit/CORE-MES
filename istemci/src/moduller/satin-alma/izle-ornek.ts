import type { HizliAcGovdesi, MalzemeSecenekleriCevabi, Talebim, TalepKategorileriCevabi, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { Ornek, OrnekIstegi, OrnekKur } from '../../ortak/gosterim/ornek.ts';
import { siparisVerme } from './izle-ornek-siparis.ts';

// Talep açma gösteriminin örnek atölyesi: yolda bir talep, kartı olan iki malzeme. Gönderilen talep listeye düşer.
const KISI: Ornek['kisi'] = {
  id: 9, ad: 'Örnek Operatör', roller: ['takimhane_operatoru'],
  islemler: ['satin-alma.talep-ac', 'sayfa.taleplerim', 'sayfa.profil', 'sayfa.bildirim-merkezi'],
};
const GUN_MS = 86_400_000;
const an = (gun: number): string => new Date(Date.now() + gun * GUN_MS).toISOString();
const kimlik = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const KARTLAR: MalzemeSecenekleriCevabi['malzemeler'] = [
  { no: 911, kod: 'ORN-TKM-01', ad: 'ORN kesici uç', birim: 'adet', kategori: 'Takım', katalogId: null, tur: 'sarf' },
  { no: 912, kod: 'ORN-SRF-02', ad: 'ORN iş eldiveni', birim: 'çift', kategori: 'Sarf', katalogId: null, tur: 'sarf' },
];
const talep = (n: number, ek: Pick<Talebim, 'id' | 'baslik' | 'durum' | 'olusturma' | 'ihtiyacTarihi' | 'aciklama' | 'kalemler'>): Talebim => ({
  no: `ORN-ST-${String(n).padStart(3, '0')}`, uretimEmriNo: null, proje: null, kaynak: 'elle', sebep: 'elle', surum: 1, duzenlenebilir: false, guncellenebilir: false, sayi: n, talepEdenAdi: KISI.ad,
  kategori: null, benim: true, oncelik: 'normal', teklifOzeti: null, rfqNo: null, siparisler: [], ...ek,
});
const kalem = (ad: string, miktar: string, birim: string, kartBekliyor: boolean): Talebim['kalemler'][number] => ({ ad, miktar, birim, kartBekliyor, uygulanan: null, fasonAdim: null });

const SABIT: Readonly<Record<string, unknown>> = {
  '/satin-alma-acik-emirler': { emirler: [] },
  // Tek kategorisi olan kişide kategori, takımhane talebinde yılın genel projesi seçili gelir.
  '/satin-alma-talepleri/kategori-secenekleri': {
    kategoriler: [{ onKod: 'TKM', ad: 'Takımhane', aciklama: 'Kesici takım, tutucu, aparat', tur: 'malzeme', siradakiNo: 'TKM-2026-001', sorumlu: null, genelProje: { id: 21, kod: 'ORN-GEN', ad: 'ORN genel giderler' } }], acilamaNedeni: null,
  } satisfies TalepKategorileriCevabi,
  '/satin-alma-talepleri/proje-secenekleri': { projeler: [] },
  '/satin-alma-menu-sayaclari': { 'dis-operasyonlar': null, talepler: null, onaylar: null, malzemeler: null, tedarikciler: null, raporlar: null, ayarlar: null },
  // Logo kapalı: aramada yalnız CORE'daki kartlar görünür.
  '/malzeme-secici-logo': { durum: 'kapali', ileti: null, kartlar: [] } satisfies LogoSeciciAramaCevabi,
  '/bildirimler/ortada': { satirlar: [] },
};

const talepAcma: OrnekKur = (bolum) => {
  const talepler: Talebim[] = [talep(1, {
    id: kimlik(1), baslik: 'ORN iş eldiveni', durum: 'siparis_verildi', olusturma: an(-3), ihtiyacTarihi: null, aciklama: '', kalemler: [kalem('ORN iş eldiveni', '20', 'çift', false)],
  })];

  function ac(govde: HizliAcGovdesi): Talebim {
    const kalemler = govde.kalemler.map((k) => {
      const kart = KARTLAR.find((x) => x.no === k.malzemeNo);
      return kalem(kart?.ad ?? k.ad ?? '', k.miktar, kart?.birim ?? k.birim ?? '', kart === undefined);
    });
    const yeni = talep(talepler.length + 1, {
      id: govde.id, baslik: kalemler.map((k) => k.ad).join(', '), durum: 'talep_onayda', olusturma: an(0), ihtiyacTarihi: govde.ihtiyacTarihi ?? null, aciklama: govde.aciklama ?? '', kalemler,
    });
    talepler.unshift(yeni);
    return yeni;
  }
  if (bolum > 0) {
    ac({ id: kimlik(2), tur: 'malzeme', ihtiyacTarihi: null, aciklama: 'Torna için', kalemler: [{ malzemeNo: 911, ad: '', birim: '', miktar: '10', aciklama: '' }] });
  }

  function oku(yol: string, arama: URLSearchParams): unknown {
    if (yol === '/satin-alma-taleplerim') return { talepler, toplam: talepler.length } satisfies TaleplerimCevabi;
    if (yol === '/satin-alma-malzeme-secenekleri') {
      const q = (arama.get('ara') ?? '').toLocaleLowerCase('tr');
      return { malzemeler: KARTLAR.filter((k) => `${k.ad} ${k.kod}`.toLocaleLowerCase('tr').includes(q)) } satisfies MalzemeSecenekleriCevabi;
    }
    return SABIT[yol];
  }

  return { kisi: KISI, cevapla: ({ yontem, yol, arama, govde }: OrnekIstegi) => (yontem === 'GET' ? oku(yol, arama) : yol === '/satin-alma-talepleri/hizli-ac' ? ac(govde as HizliAcGovdesi) : undefined) };
};

export const ornekler: Readonly<Record<string, OrnekKur>> = { 'talep-acma': talepAcma, 'siparis-verme': siparisVerme };
