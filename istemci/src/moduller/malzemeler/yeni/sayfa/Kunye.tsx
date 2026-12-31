import type { ReactNode } from 'react';
import type { FiyatBilgisi } from '#paylasilan/sozlesme/malzeme-izi.ts';
import { Bant, Dugme, KilitliDeger, Rozet, Simge, YETKI_ADI } from '../../../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import * as K from '../kurallar/index.ts';
import type { KartKaydi } from '../tipler.ts';
import type { KgFiyati } from '../veri.ts';
import { kategoriAdi, yerlilikMetni } from '../katalog/kategori.ts';
import { bolumAdimi } from '../sihirbaz/acilis.ts';
import type { KartGorunumu } from './kart-gorunumu.ts';
import { useIzOkumasi, useStokOkumasi } from './okumalar.ts';
import { eksikAlanlar, type EksikOzeti } from './sayilar.ts';

// Teknik ve alternatifler sekmesinde duran föy bölümleri; gerisi Özet'teki künyededir.
const TEKNIK_BOLUMLER: ReadonlySet<string> = new Set(['Eşdeğerler ve diğer adlar', 'Teknik özellikler', 'Ek özellikler', 'Kod ve açıklamalar', 'Operasyonlar']);
export const teknikMi = (baslik: string): boolean => TEKNIK_BOLUMLER.has(baslik);

// Üretilen parçada başlıkta yazan üç bilgi.
const BASLIKTAKI_RESIM: ReadonlySet<string> = new Set(['Teknik resim no', 'Revizyon', 'Müşteri parça no']);
const KISA_AD: Readonly<Record<string, string>> = {
  'kg fiyatı (satın alma)': 'kg fiyatı', 'Parça ağırlığı': 'Ağırlık', Ölçüler: 'Ölçü', Sertifikalar: 'Sertifika', Notlar: 'Not',
};
const basliktaYazar = (ad: string, deger: string, x: KartKaydi, b: K.KuralBaglami, uretilen: boolean): boolean =>
  ad === 'Aile' || ad === 'Malzeme türü' || deger === kategoriAdi(x, b) || (ad === 'Ürün adı' && deger === x.com.ad) || (uretilen && BASLIKTAKI_RESIM.has(ad));

interface Satir { ad: string; deger: ReactNode; alt?: ReactNode; eksik?: true; degisti?: true }
interface Grup { bolum: string; satirlar: Satir[]; not?: string }

const PARA = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
// Fiyat yoksa "—": sıfır uydurulmaz.
const para = (m: string | null, birim: string): string => (m === null ? '—' : `${PARA.format(Number(m))} ${birim}`);
const tlBirimi = (birim: string): string => (birim ? `TL/${birim}` : 'TL');
const buyukBas = (s: string): string => s.charAt(0).toLocaleUpperCase('tr') + s.slice(1);

export interface FiyatSayisi { deger: string; birim: string; not: string }
// Üstteki fiyat son alıştır; dövizliyse TL karşılığı altında yazar.
function sonAlisSayisi(s: FiyatBilgisi['sonAlis'], birim: string): FiyatSayisi | null {
  if (!s) return null;
  const tl = s.paraBirimi === 'TRY';
  return {
    deger: PARA.format(Number(s.birimFiyat)), birim: `${tl ? 'TL' : s.paraBirimi}${birim ? `/${birim}` : ''}`,
    not: `${tarihMetni(s.zaman.slice(0, 10))}${tl || s.tryBirimFiyat === null ? '' : `, ${para(s.tryBirimFiyat, tlBirimi(birim))}`}`,
  };
}
// Okuma başka bölümle ortaktır, kapalıyken de önbellekteki cevabı verir: yetki ayrıca bakılır.
export function useSonAlis(g: KartGorunumu): FiyatSayisi | null {
  const iz = useIzOkumasi(g.no, g.alisGorur).data;
  return g.alisGorur ? sonAlisSayisi(iz?.para?.sonAlis ?? null, g.birim) : null;
}

export interface KunyeOzellikleri {
  x: KartKaydi;
  b: K.KuralBaglami;
  g: KartGorunumu;
  // undefined: okunmadı; null: fiyatı bilinmeyen kart. Okuma sürerken kilit çizilmez: yetkisi olan kişi yetkisiz sanılırdı.
  kgFiyati: KgFiyati | null | undefined;
  fiyatKilitli: boolean;
  eksikYaz: boolean;
  sonAlisUstte: boolean;
  // Bölümü düzenlemeye açan eylem; yazamayanda ve kilitli kartta null.
  duzenle: ((adim: number) => void) | null;
}

function alisSatirlari(p: FiyatBilgisi, g: KartGorunumu, { kgYazili, sonAlisUstte }: { kgYazili: boolean; sonAlisUstte: boolean }): Satir[] {
  const tl = tlBirimi(g.birim);
  const son = sonAlisSayisi(p.sonAlis, g.birim);
  const l: Satir[] = [];
  if (p.ortalamaAlis?.tryBirimFiyat) l.push({ ad: 'Ortalama alış', deger: para(p.ortalamaAlis.tryBirimFiyat, tl), alt: `${String(p.ortalamaAlis.teslimSayisi)} teslimden` });
  if (son && !sonAlisUstte) l.push({ ad: 'Son alış', deger: `${son.deger} ${son.birim}`, alt: son.not });
  if (p.kg && !kgYazili) l.push({ ad: 'kg fiyatı', deger: para(p.kg.kgFiyati, `${p.kg.paraBirimi}/kg`), alt: `${tarihMetni(p.kg.gecerlilik.slice(0, 10))}, birim başına ${para(p.kg.tryBirimFiyati, tl)}` });
  return l;
}

function useGruplar({ x, b, g, kgFiyati, fiyatKilitli, eksikYaz, sonAlisUstte }: KunyeOzellikleri): Grup[] {
  const alis = useIzOkumasi(g.no, g.alisGorur);
  const stok = useStokOkumasi(g.no, g.stokGorur).data;
  const ham = K.foyVerisi(x, b);
  const foy = kgFiyati === undefined ? ham : K.kgFiyatiEkle(ham, K.kgFiyatiSatirlari(ham, kgFiyati));
  const gruplar: Grup[] = [];
  const grup = (bolum: string): Grup => {
    const var_ = gruplar.find((y) => y.bolum === bolum);
    if (var_) return var_;
    const yeni: Grup = { bolum, satirlar: [] };
    gruplar.push(yeni);
    return yeni;
  };
  const kartFiyati: { ad: string; deger: string }[] = [];
  for (const f of foy.bolumler) {
    if (teknikMi(f.baslik)) continue;
    const y = grup(f.baslik);
    if (f.not) y.not = f.not;
    for (const s of f.satirlar) {
      if (s.ad === 'Birim fiyat' || s.ad.startsWith('kg fiyatı')) { if (s.deger !== '—') kartFiyati.push({ ad: KISA_AD[s.ad] ?? s.ad, deger: s.deger }); continue; }
      if (!basliktaYazar(s.ad, s.deger, x, b, g.uretilen)) y.satirlar.push({ ad: KISA_AD[s.ad] ?? s.ad, deger: s.deger, ...(s.degisti ? { degisti: true as const } : {}) });
    }
  }
  const yerlilik = yerlilikMetni(x);
  if (yerlilik && !gruplar.some((y) => y.satirlar.some((s) => s.ad.startsWith('Yerlilik')))) grup('Tanım').satirlar.push({ ad: 'Yerlilik', deger: yerlilik });
  if (eksikYaz) for (const e of eksikAlanlar(x)) grup(e.bolum).satirlar.push({ ad: buyukBas(e.ad), deger: 'Yazılmamış', eksik: true });
  if (stok && !gruplar.some((y) => y.satirlar.some((s) => s.ad === 'Depo yeri'))) {
    const yeri = stok.ayar.varsayilanKonum?.kod ?? stok.satir.varsayilanKonum ?? null;
    grup('Ticari').satirlar.push({ ad: 'Depo yeri', deger: yeri === null ? <span className="tc-ms-not">Tanımlı değil</span> : <span className="tc-ms-mono">{yeri}</span> });
  }

  // Stok birimi kg olan kartta birim fiyat ile kg fiyatı aynı sayıdır: bir kez yazılır.
  const [birimFiyat, kg] = [kartFiyati.find((f) => f.ad === 'Birim fiyat'), kartFiyati.find((f) => f.ad === 'kg fiyatı')];
  const fiyat: Satir[] = birimFiyat && kg && kg.deger.startsWith(birimFiyat.deger.split(' / ')[0]!) ? kartFiyati.filter((f) => f !== birimFiyat) : [...kartFiyati];
  if (g.alisGorur && alis.isError) fiyat.push({ ad: 'Alış', deger: <>Okunamadı <Dugme simge="rotate" onClick={() => { void alis.refetch(); }}>Yenile</Dugme></> });
  const p = g.alisGorur ? alis.data?.para ?? null : null;
  if (p) fiyat.push(...alisSatirlari(p, g, { kgYazili: kg !== undefined, sonAlisUstte }));
  if (fiyatKilitli && x.tur === 'hammadde') fiyat.unshift({ ad: 'Birim fiyat', deger: <KilitliDeger yetki={YETKI_ADI.satinAlmaFiyati} /> });
  // "Kayıt yok" yalnız alış okunup boş gelince söylenir; okunmayan ya da görülmeyen alış yok sayılmaz.
  if (fiyat.length === 0 && !g.uretilen && !sonAlisUstte && p !== null && x.tur !== 'hizmet') fiyat.push({ ad: 'Alış', deger: <span className="tc-ms-not">Kayıt yok</span> });
  if (fiyat.length > 0) grup('Fiyat').satirlar.push(...fiyat);
  return gruplar.filter((y) => y.satirlar.length > 0);
}

// Kartın elle yazılan bilgisi: etiket soluk, değer düz; yalnız boş kalan önemli alan renklidir ve yerinden yazılır.
export function Kunye(o: KunyeOzellikleri) {
  const gruplar = useGruplar(o);
  const { x, b, duzenle } = o;
  const ac = (bolum: string) => {
    const adim = duzenle === null ? null : bolumAdimi(x, bolum, b);
    return adim === null || duzenle === null ? null : () => { duzenle(adim); };
  };
  return (
    <div className="tc-ms-kunye" role="group" aria-label="Künye">
      {gruplar.map((gr) => {
        const degistir = ac(gr.bolum);
        return (
          <section key={gr.bolum} aria-label={gr.bolum}>
            <header>
              <h3>{gr.bolum}</h3>
              {degistir && <button type="button" className="tc-ms-kalem" aria-label={`${gr.bolum} bölümünü değiştir`} title="Bu bölümü değiştir" onClick={degistir}><Simge ad="edit" boyut="k" /></button>}
            </header>
            <dl>
              {gr.satirlar.map((s, i) => (
                <div key={`${s.ad}-${String(i)}`}>
                  <dt>{s.ad}</dt>
                  <dd data-eksik={s.eksik ? '' : undefined}>
                    {s.eksik && degistir ? <button type="button" className="tc-ms-yaz" aria-label={`${s.ad} yaz`} onClick={degistir}><Simge ad="plus" boyut="k" />Yaz</button> : s.deger}
                    {s.degisti && <> <Rozet ton="uyari">Değiştirildi</Rozet></>}
                    {s.alt && <small> {s.alt}</small>}
                  </dd>
                </div>
              ))}
            </dl>
            {gr.not && <p className="tc-ms-not">{gr.not}</p>}
          </section>
        );
      })}
    </div>
  );
}

// Taslakta onayı durduran ve önerilen boş alanlar tek satırda; künye onları yinelemez. Öteki kartta önerilen alan künyede kendi satırında yazar; burada yalnız
// ayarda zorunlu olup künyede satırı olmayan alan söylenir.
export function EksikBilgi({ eksik, kunyede, taslak, onayAkisi, tamamla }: {
  eksik: EksikOzeti; kunyede: readonly string[]; taslak: boolean; onayAkisi: boolean; tamamla: (() => void) | null;
}) {
  const cumle = (bas: string, l: readonly string[]) => (l.length > 0 ? [`${bas}: ${l.join(', ')}.`] : []);
  const metin = taslak ? [...cumle(onayAkisi ? 'Onay için gerekli' : 'Aktifleştirmek için gerekli', eksik.zorunlu), ...cumle('Eksik bilgi', eksik.onerilen)]
    : cumle('Eksik bilgi', eksik.zorunlu.filter((e) => !kunyede.includes(e)));
  if (metin.length === 0) return null;
  return (
    <Bant ton="uyari" rol="note">
      <span className="tc-ms-eksik">
        <span>{metin.join(' ')}</span>
        {tamamla && <Dugme simge="edit" onClick={tamamla}>Tamamla</Dugme>}
      </span>
    </Bant>
  );
}
