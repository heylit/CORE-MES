import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Dugme } from '../../ortak/arayuz/index.ts';
import { paraMetni, tarihMetni } from './gorunum.ts';
import { kalemTutari, type SiparisOzeti } from './siparis-ozeti.ts';
import './siparis-formu.css';
import './teklif-formu.css';

interface OzetOzellikleri {
  ozet: SiparisOzeti;
  paraBirimi: string;
  kdvOrani: string;
  fiyatGorur: boolean;
  eksikler: readonly string[];
  kaydetMetni: string;
  gonderiliyor: boolean;
  vazgec: () => void;
  yazdir: () => void;
}

// Özet formun en altında akışın parçasıdır (3903 E): kalem sayısı, ön hesap tutarları, eksik alanlar ve kayıt düğmeleri.
// Tutar ön hesaptır; kesin tutarı sunucu kayıtta hesaplar. Fiyat yetkisi olmayan tutar görmez.
export function SiparisFormuOzeti({ ozet, paraBirimi, kdvOrani, fiyatGorur, eksikler, kaydetMetni, gonderiliyor, vazgec, yazdir }: OzetOzellikleri) {
  const pb = paraBirimi.trim().toUpperCase();
  return (
    <section className="tc-spf-bolum tc-spf-ozet-bolum" aria-labelledby="siparis-ozet">
      <h2 id="siparis-ozet" className="tc-spf-baslik">Özet</h2>
        <div className="tc-spf-ozet">
          <dl className="tc-spf-tutarlar">
            <div><dt>Kalem</dt><dd>{ozet.kalemSayisi}</dd></div>
            {fiyatGorur && (
              <>
                <div><dt>Ara toplam</dt><dd>{paraMetni(ozet.araToplam, pb)}</dd></div>
                <div><dt>{`KDV %${kdvOrani.trim() === '' ? '—' : kdvOrani.trim()}`}</dt><dd>{paraMetni(ozet.kdvTutari, pb)}</dd></div>
                <div className="tc-spf-genel"><dt>Genel toplam</dt><dd>{paraMetni(ozet.genelToplam, pb)}</dd></div>
              </>
            )}
          </dl>
          {fiyatGorur && <p className="tc-sp-ipucu">{ozet.fiyatsiz > 0 ? `${String(ozet.fiyatsiz)} kalem fiyatsız; toplama girmedi. Fiyatsız sipariş onaylanmaz.` : 'Ön hesap; kesin tutar kayıtta hesaplanır.'}</p>}
          {eksikler.length === 0
            ? <p className="tc-spf-tamam" role="status">Eksik alan yok.</p>
            : (
              <div className="tc-spf-eksik" role="status">
                <strong>{`${String(eksikler.length)} eksik`}</strong>
                <ul>{eksikler.map((e) => <li key={e}>{e}</li>)}</ul>
              </div>
            )}
          <div className="tc-sp-alt-cubuk">
            <Dugme onClick={vazgec} disabled={gonderiliyor}>Vazgeç</Dugme>
            <Dugme simge="printer" onClick={yazdir}>Yazdır / PDF</Dugme>
            <Dugme tur="birincil" type="submit" simge="check" yukleniyor={gonderiliyor}>{kaydetMetni}</Dugme>
          </div>
        </div>
    </section>
  );
}

export interface KagitKalemi { kod: string | null; ad: string; miktar: string; birim: string | null; birimFiyat: string; termin: string | null; aciklama: string }
export interface KagitVerisi {
  no: string | null;
  firma: string | null;
  musteriSiparisNo: string;
  siparisTarihi: string;
  termin: string;
  paraBirimi: string;
  kdvOrani: string;
  odemeKosulu: string;
  odemeVadesiGun: string;
  aciklama: string;
  kalemler: readonly KagitKalemi[];
  ozet: SiparisOzeti;
  fiyatGorur: boolean;
}

const bosIse = (m: string): string => (m.trim() === '' ? '—' : m.trim());

// Basılan sipariş formu: ekranda görünmez, yazdırırken yalnız o basılır (teklif formunun kâğıdı ve basım kuralları).
// Formdaki o anki değerlerden çizilir; kayıtsız taslakta numara yerine "Taslak" yazar.
export function SiparisKagidi({ veri }: { veri: KagitVerisi }) {
  const pb = veri.paraBirimi.trim().toUpperCase();
  const kodlu = veri.kalemler.some((k) => k.kod !== null);
  const bilgi: [string, string][] = [
    ['Müşteri', veri.firma ?? '—'],
    ['Müşteri sipariş no', bosIse(veri.musteriSiparisNo)],
  ];
  const siparis: [string, string][] = [
    ['Sipariş no', veri.no ?? 'Taslak'],
    ['Sipariş tarihi', tarihMetni(veri.siparisTarihi || null)],
    ['Termin', tarihMetni(veri.termin || null)],
    ['Para birimi', bosIse(pb)],
  ];
  const kosul: [string, string][] = [
    ['Ödeme koşulu', bosIse(veri.odemeKosulu)],
    ...(veri.fiyatGorur && veri.odemeVadesiGun.trim() !== '' ? [['Ödeme vadesi', `${veri.odemeVadesiGun.trim()} gün`] as [string, string]] : []),
    ...(veri.aciklama.trim() === '' ? [] : [['Açıklama', veri.aciklama.trim()] as [string, string]]),
  ];
  return createPortal(
    <div className="tc-tf-baski">
      <article className="tc-tf-kagit" data-theme="light" lang="tr" aria-label={`Satış siparişi ${veri.no ?? 'taslak'}`}>
        <header className="tc-tf-ust tc-tf-bant">
          <span />
          <h1 className="tc-tf-baslik">SATIŞ SİPARİŞİ</h1>
          <span className="tc-tf-kurum">{veri.no ?? 'Taslak'}</span>
        </header>
        <div className="tc-tf-bilgi">
          <section><h2>Müşteri</h2><dl className="tc-tf-meta">{bilgi.map(([dt, dd]) => <div key={dt}><dt>{dt}</dt><dd>{dd}</dd></div>)}</dl></section>
          <section><h2>Sipariş</h2><dl className="tc-tf-meta">{siparis.map(([dt, dd]) => <div key={dt}><dt>{dt}</dt><dd>{dd}</dd></div>)}</dl></section>
        </div>
        <table className="tc-tf-tablo">
          <thead>
            <tr>
              <th className="tc-tf-sag">#</th>{kodlu && <th>Kod</th>}<th>Açıklama</th><th className="tc-tf-sag">Miktar</th><th className="tc-tf-birim">Birim</th>
              <th>Termin</th>{veri.fiyatGorur && <><th className="tc-tf-sag">Birim fiyat</th><th className="tc-tf-sag">{`Tutar (${pb})`}</th></>}
            </tr>
          </thead>
          <tbody>
            {veri.kalemler.map((k, i) => (
              <tr key={`${String(i)}-${k.ad}`}>
                <td className="tc-tf-sag">{i + 1}</td>
                {kodlu && <td className="tc-tf-kod">{k.kod ?? ''}</td>}
                <td>{k.aciklama.trim() === '' ? k.ad : `${k.ad} · ${k.aciklama.trim()}`}</td>
                <td className="tc-tf-sag">{bosIse(k.miktar)}</td>
                <td className="tc-tf-birim">{k.birim ?? ''}</td>
                <td>{tarihMetni(k.termin ?? (veri.termin || null))}</td>
                {veri.fiyatGorur && (
                  <>
                    <td className="tc-tf-sag">{bosIse(k.birimFiyat)}</td>
                    <td className="tc-tf-sag">{paraMetni(kalemTutari(k), "").trim()}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {veri.fiyatGorur && (
          <dl className="tc-tf-toplam">
            <div><dt>Ara toplam</dt><dd>{paraMetni(veri.ozet.araToplam, pb)}</dd></div>
            <div><dt>{`KDV %${bosIse(veri.kdvOrani)}`}</dt><dd>{paraMetni(veri.ozet.kdvTutari, pb)}</dd></div>
            <div><dt><strong>Genel toplam</strong></dt><dd><strong>{paraMetni(veri.ozet.genelToplam, pb)}</strong></dd></div>
          </dl>
        )}
        <section className="tc-tf-bolum"><h2>Koşullar</h2><dl className="tc-tf-meta">{kosul.map(([dt, dd]) => <div key={dt}><dt>{dt}</dt><dd>{dd}</dd></div>)}</dl></section>
        <div className="tc-tf-imzalar">
          <div className="tc-tf-imza"><span className="tc-tf-onay">Hazırlayan</span></div>
          <div className="tc-tf-imza"><span className="tc-tf-onay">Onaylayan</span></div>
        </div>
      </article>
    </div>,
    document.body,
  );
}

// PDF'in dosya adı belge başlığından gelir; basım bitince eski başlık döner (teklif formuyla aynı yol: tarayıcının basım penceresi).
export function useBasim(dosyaAdi: string): () => void {
  useEffect(() => {
    const eski = document.title;
    const bitti = () => { document.title = eski; };
    window.addEventListener('afterprint', bitti);
    return () => { window.removeEventListener('afterprint', bitti); bitti(); };
  }, []);
  return () => {
    document.title = dosyaAdi;
    window.print();
  };
}
