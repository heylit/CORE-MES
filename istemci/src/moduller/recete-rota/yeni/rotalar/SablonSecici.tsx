import { useState } from 'react';
import { Dugme, Girdi, Pencere, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { duzenlemeAcar } from '../yetki.ts';
import { KaynakAyrintisi, KaynakListesi, useKaynakSecimi } from './KaynakSecici.tsx';
import { acikRevizyon, sirali } from './kurallar.ts';
import type { RotaEkrani } from './ortak.tsx';
import { KONUM_ADI, type EklemeKonumu } from './sablonSecimi.ts';
import { useRotaSablonKomutu } from './sablonVerisi.ts';
import type { RrDurumu } from '../veri.ts';
import { RotaDosyasiPenceresi } from './RotaDosyasi.tsx';
import { dosyadaOlmayanlar } from './rotaDosyasi.ts';
import { yeniKimlik } from './useRotaDuzeni.ts';

// 3273 a (D), 5088: boş rotada önerilen kaynak seçili gelir; "Başla" tek dokunuştur, ardından "Geri al" bildirimi gelir.
export function SablonSecici({ r, urunId }: { r: RotaEkrani; urunId: string }) {
  const { duzen, yetki } = r;
  const yazabilir = duzenlemeAcar(yetki, acikRevizyon(duzen.revler(urunId)) !== null);
  if (!yazabilir || !duzen.h.malzeme.has(urunId)) return <div className="tc-rr1-noroute">Rota yok.</div>;
  return <RotayaBasla key={urunId} r={r} urunId={urunId} />;
}

function RotayaBasla({ r, urunId }: { r: RotaEkrani; urunId: string }) {
  const { duzen } = r;
  const k = useKaynakSecimi(r, urunId, true);
  const s = k.secili;
  const basla = () => {
    if (s === null) return;
    if (s.tur === 'sablon') { void duzen.sablondanBasla(urunId, s.sablon); return; }
    // Rotanın tamamı, açık taslağı olmayan üründe revizyon notuyla kopyalanır; bir bölümü ya da boş taslağa alınan yerel eklemedir.
    const tamami = k.malzeme && k.alinan.length === k.adimlar.length && acikRevizyon(duzen.revler(urunId)) === null && !duzen.taslakVar(urunId);
    if (tamami) duzen.kopyala(s.urun.id, urunId, { adimlar: k.adimlar, revId: duzen.kaynakRevId(s.urun.id) });
    else duzen.urundenAl(urunId, s.urun.id, new Set(k.alinan.map((a) => a.id)), { malzeme: k.malzeme, konum: 'yerine', seciliId: null });
  };
  const kismi = s?.tur === 'urun' && k.alinan.length < k.adimlar.length;
  return (
    <div className="tc-rr1-sb" role="region" aria-label="Rotaya başla">
      <div className="tc-rr1-sb-kutu">
        <header className="tc-rr1-sb-baslik">
          <h3>Bu ürünün rotası yok. Nasıl başlayalım?</h3>
          <span className="tc-rr1-sb-dugmeler">
            <Dugme tur="ikincil" simge="file" onClick={() => { r.exceldenAc(urunId); }}>Excel'den yükle</Dugme>
            <Dugme tur="ikincil" simge="plus" onClick={() => { r.sec({ tur: 'adimEkle', urunId, sonraId: null }); r.paletAc(); }}>Boş başla</Dugme>
          </span>
        </header>
        <div className="tc-rr1-ua">
          <KaynakListesi k={k} />
          <KaynakAyrintisi k={k} eylem={(
            <Dugme tur="birincil" simge="play" disabled={!k.uygun} yukleniyor={duzen.mesgul} onClick={basla}>
              {kismi ? `${String(k.alinan.length)} adımla başla` : 'Başla'}
            </Dugme>
          )} />
        </div>
      </div>
    </div>
  );
}

function KonumSecimi({ konum, setKonum, seciliId, varOlan, dosyadan = false, silinecek = [] }: {
  konum: EklemeKonumu; setKonum: (k: EklemeKonumu) => void; seciliId: string | null; varOlan: number; dosyadan?: boolean;
  // Var olan rotada olup yeni adımlarda bulunmayacak bilgiler.
  silinecek?: readonly string[];
}) {
  return (
    <fieldset className="tc-rr1-sb-konum">
      <legend>Nereye eklensin?</legend>
      {(Object.keys(KONUM_ADI) as EklemeKonumu[]).map((x) => (
        <label key={x}>
          <input type="radio" name="ekleme-konumu" value={x} checked={konum === x} disabled={x === 'sonra' && seciliId === null} onChange={() => { setKonum(x); }} /> {KONUM_ADI[x]}
        </label>
      ))}
      {seciliId === null && <p className="tc-rr1-ipucu">Seçili adımdan sonraya eklemek için önce tabloda adımın adına dokunup panelini açın.</p>}
      {konum === 'yerine' && <p className="tc-rr1-ua-uyari" role="status">{`Var olan ${String(varOlan)} adım silinir; Geri al ile döner.${silinecek.length > 0 ? ` Dosyada olmadığı için birlikte silinecek: ${silinecek.join(', ')}.` : ''}${dosyadan ? ' Silinen adımların talimat, şartname ve ekipmanı yeni adımlara geçmez.' : ''}`}</p>}
    </fieldset>
  );
}

// 5089: Excel dosyasındaki rota ürünün taslağına girer.
export function UrunDosyaPenceresi({ r, durum, urunId, kapat, seciliId }: { r: RotaEkrani; durum: RrDurumu; urunId: string; kapat: () => void; seciliId: string | null }) {
  const { duzen } = r;
  const dolu = duzen.adimlar(urunId);
  const [secilenKonum, setKonum] = useState<EklemeKonumu>(seciliId === null ? 'sona' : 'sonra');
  const konum = dolu.length === 0 ? 'yerine' : secilenKonum;
  return (
    <RotaDosyasiPenceresi durum={durum} urunId={urunId} dolu={dolu} ad={duzen.h.malzeme.get(urunId)?.code ?? 'rota'} kimlik={yeniKimlik} kapat={kapat}
      eylemAdi={(n) => (dolu.length === 0 ? `${String(n)} adımla başla` : konum === 'yerine' ? `${String(n)} adımla değiştir` : `${String(n)} adımı ekle`)} uygula={(l) => duzen.dosyadanAl(urunId, l, konum, seciliId)}>
      {dolu.length > 0 && <div className="tc-rr1-ua"><KonumSecimi konum={konum} setKonum={setKonum} seciliId={seciliId} varOlan={dolu.length} dosyadan silinecek={dosyadaOlmayanlar(dolu)} /></div>}
    </RotaDosyasiPenceresi>
  );
}

// Dolu taslağa ekleme: aynı seçim, ek olarak eklenecek yer. Adımı olmayan taslakta yer sorulmaz.
export function KaynakPenceresi({ r, urunId, kapat, seciliId }: { r: RotaEkrani; urunId: string; kapat: () => void; seciliId: string | null }) {
  const { duzen } = r;
  const varOlan = duzen.adimlar(urunId).length;
  const bos = varOlan === 0;
  const k = useKaynakSecimi(r, urunId, bos);
  const [secilenKonum, setKonum] = useState<EklemeKonumu>(seciliId === null ? 'sona' : 'sonra');
  const konum = bos ? 'yerine' : secilenKonum;
  const s = k.secili;
  const adet = s === null ? 0 : s.tur === 'sablon' ? s.sablon.adimlar.length : k.alinan.length;
  const uygula = () => {
    if (s === null) return;
    const oldu = s.tur === 'sablon' ? duzen.sablonEkle(urunId, s.sablon, konum, seciliId)
      : duzen.urundenAl(urunId, s.urun.id, new Set(k.alinan.map((a) => a.id)), { malzeme: k.malzeme, konum, seciliId });
    if (oldu) kapat();
  };
  return (
    <Pencere acik genis kapat={kapat} baslik="Şablon ya da üründen ekle" alt={(
      <>
        <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="plus" disabled={!k.uygun} yukleniyor={duzen.mesgul} onClick={uygula}>{`${String(adet)} adımı ekle`}</Dugme>
      </>
    )}>
      <div className="tc-rr1-ua">
        <KaynakListesi k={k} />
        <KaynakAyrintisi k={k}>
          {!bos && (
            <KonumSecimi konum={konum} setKonum={setKonum} seciliId={seciliId} varOlan={varOlan} />
          )}
        </KaynakAyrintisi>
      </div>
    </Pencere>
  );
}

// "Şablon olarak sakla": gösterilen rotanın operasyon sırası yeni şablon olur (giren, süre ve kaynak şablona girmez; sözleşme yalnız sıra ister).
export function SablonSaklaPenceresi({ r, urunId, acik, kapat }: { r: RotaEkrani; urunId: string; acik: boolean; kapat: () => void }) {
  const komut = useRotaSablonKomutu();
  const { bildir } = useBildirim();
  const urun = r.duzen.h.malzeme.get(urunId);
  const [ad, setAd] = useState('');
  const [sozcuk, setSozcuk] = useState('');
  const [aciklama, setAciklama] = useState('');
  const adimlar = sirali(r.duzen.adimlar(urunId)).filter((a) => a.opId !== '').map((a) => ({ operasyonTipiId: Number(a.opId), ad: a.name.trim() || (r.duzen.opAdi(a.opId) ?? '') }));
  const kaydet = () => {
    komut.mutate({ ad: 'ekle', govde: {
      ad: ad.trim(), aciklama: aciklama.trim() || null, adimlar,
      oneriSozcukleri: [...new Set(sozcuk.split(',').map((x) => x.trim()).filter((x) => x !== ''))],
    } }, {
      onSuccess: () => { bildir('tamam', `${ad.trim()} şablonu saklandı; boş rotalarda önerilir.`); setAd(''); setSozcuk(''); setAciklama(''); kapat(); },
      onError: (h) => { bildir('hata', `Şablon saklanamadı: ${h.message}`); },
    });
  };
  return (
    <Pencere acik={acik} kapat={kapat} baslik="Şablon olarak sakla" alt={(
      <>
        <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={ad.trim() === '' || adimlar.length === 0} yukleniyor={komut.isPending} onClick={kaydet}>Sakla</Dugme>
      </>
    )}>
      <p className="tc-rr1-ipucu">{`${urun?.code ?? ''} rotasının ${String(adimlar.length)} adımı operasyon sırasıyla saklanır; süre ve istasyon her kullanımda katalogdan gelir.`}</p>
      <Girdi etiket="Şablon adı" value={ad} maxLength={120} onChange={(e) => { setAd(e.target.value); }} />
      <Girdi etiket="Öneri sözcükleri" ipucu="Virgülle ayır; ürün adında geçerse şablon önerilir (ör. MİL, FLANŞ)." value={sozcuk}
        onChange={(e) => { setSozcuk(e.target.value); }} />
      <Girdi etiket="Açıklama" value={aciklama} maxLength={500} onChange={(e) => { setAciklama(e.target.value); }} />
    </Pencere>
  );
}
