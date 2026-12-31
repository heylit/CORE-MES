import { useState } from 'react';
import type { KayitSecimi } from '#paylasilan/sozlesme/denetim.ts';
import type { MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, GitBaglantisi, Kart, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { useTelefon } from '../../../../ortak/arayuz/telefon.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { MalzemeDegisiklikleri } from '../../../degisiklik-yonetimi/disari.ts';
import { gecmisAdresi } from '../../../denetim/disari.ts';
import { tarihSaat } from '../katalog/paneller.tsx';
import type { KatalogKarti } from '../tipler.ts';
import { HAREKET_ADI, hareketMiktari, hareketYeri, type KartGorunumu } from './kart-gorunumu.ts';
import { useStokOkumasi } from './okumalar.ts';

type Hareket = MalzemeAyrintiCevabi['sonHareketler'][number];
const zaman = (z: string): string => new Date(z).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

const hareketSutunlari = (birim: string, telefon: boolean): readonly Sutun<Hareket>[] => [
  ...(telefon ? [] : [{ anahtar: 'zaman', baslik: 'Zaman', kirilmaz: true, hucre: (h: Hareket) => zaman(h.zaman) }]),
  { anahtar: 'hareket', baslik: 'Hareket', hucre: (h) => (
    <span className="tc-ms-iki">{HAREKET_ADI[h.tur]}<small>{[telefon && zaman(h.zaman), hareketYeri(h), h.emirNo, h.kisiAd].filter(Boolean).join(', ')}</small></span>
  ) },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (h) => <strong>{hareketMiktari(h, birim)}</strong> },
];

function StokHareketleri({ g }: { g: KartGorunumu }) {
  const telefon = useTelefon();
  const stok = useStokOkumasi(g.no, g.stokGorur);
  return (
    <Kart baslik="Stok hareketleri" simge="box" sag={<GitBaglantisi to={`/stok/hareketler?malzemeId=${String(g.no)}`}>Bütün hareketler</GitBaglantisi>}>
      {stok.isPending ? <DurumKutusu durum="yukleniyor" />
        : stok.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(stok.error, 'Hareketler okunamadı')} yenile={() => { void stok.refetch(); }} />
        : stok.data.sonHareketler.length === 0 ? <p className="tc-ms-not">Hiç stok hareketi yok.</p>
        : <Tablo etiket="Stok hareketleri" sutunlar={hareketSutunlari(g.birim, telefon)} satirlar={stok.data.sonHareketler} satirAnahtari={(h) => h.id} bosMesaj="Hareket yok." />}
    </Kart>
  );
}

interface RevizyonGirdisi { t: number; by?: unknown; byAd?: string; yeni?: boolean; ch?: { f: string; a: string; b: string }[]; not?: string }
const EN_COK_KAYIT = 5;
const EN_COK_ALAN = 12;

function KartDegisiklikleri({ kart, kayitlar, denetimOkur }: { kart: KatalogKarti; kayitlar: KayitSecimi[]; denetimOkur: boolean }) {
  const [hepsi, hepsiYaz] = useState(false);
  const revizyonlar = [...((kart.kayit.rev ?? []) as RevizyonGirdisi[])].reverse();
  const gorunen = hepsi ? revizyonlar : revizyonlar.slice(0, EN_COK_KAYIT);
  return (
    <Kart baslik="Karttaki değişiklikler" simge="edit" {...(denetimOkur ? { sag: <GitBaglantisi to={gecmisAdresi(kayitlar)}>Ayrıntılı kayıt</GitBaglantisi> } : {})}>
      {revizyonlar.length === 0 ? <p className="tc-ms-not">Kayıtlı alan değişikliği yok.</p> : (
        <ol className="tc-ms-revler">
          {gorunen.map((r, i) => (
            <li key={i}>
              <span><b>{r.yeni ? 'Kaydı oluşturdu' : r.ch?.length ? `${String(r.ch.length)} alanı değiştirdi` : 'Değişiklik olmadan kaydetti'}</b><small>{`${tarihSaat(r.t)}, ${r.byAd || (r.by ? 'Bir kullanıcı' : 'Bu tarayıcı')}`}</small></span>
              {r.ch && r.ch.length > 0 && (
                <ul>
                  {r.ch.slice(0, EN_COK_ALAN).map((c, j) => <li key={j}>{c.f}: <s>{c.a || 'boş'}</s> → {c.b || 'boş'}</li>)}
                  {r.ch.length > EN_COK_ALAN && <li>{`ve ${String(r.ch.length - EN_COK_ALAN)} alan daha`}</li>}
                </ul>
              )}
              {r.not && <p className="tc-ms-not">Not: {r.not}</p>}
            </li>
          ))}
        </ol>
      )}
      {revizyonlar.length > gorunen.length && <Dugme onClick={() => { hepsiYaz(true); }}>{`${String(revizyonlar.length - gorunen.length)} kayıt daha`}</Dugme>}
    </Kart>
  );
}

// Kartın geçmişi tek yerde: stok hareketleri, karttaki alan değişiklikleri, değişiklik talepleri ve parça revizyonları.
export function GecmisSekmesi({ kart, g, degisiklikGorur, denetimOkur }: { kart: KatalogKarti; g: KartGorunumu; degisiklikGorur: boolean; denetimOkur: boolean }) {
  // 3572 a: kartın alternatif setleri, set alanları ve elle seçilen kartlar da geçmişindedir.
  const kayitlar: KayitSecimi[] = [
    { tablo: 'malzeme_katalog_karti', anahtar: { kimlik: kart.kimlik } },
    ...['malzeme_alternatif_seti', 'malzeme_alternatif_seti_niteligi', 'malzeme_secili_alternatif'].map((tablo) => ({ tablo, anahtar: { ana_no: kart.no } }) as KayitSecimi),
  ];
  return (
    <>
      <div className="tc-ms-yan-yana" data-tek={g.stokGorur ? undefined : ''}>
        {g.stokGorur && <StokHareketleri g={g} />}
        <KartDegisiklikleri kart={kart} kayitlar={kayitlar} denetimOkur={denetimOkur} />
      </div>
      {degisiklikGorur && <MalzemeDegisiklikleri malzemeId={kart.no} />}
    </>
  );
}
