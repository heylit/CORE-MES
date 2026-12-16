import { useBildirim, Dugme, Menu, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import {
  operasyonKodu, adimAdi, adimGuncelle, adimSil, disKontrolMu, fasonMu, istasyonYaz, seritKomsusu, seritteKaydir, sirali, statuNo, sureYaz,
  type Adim,
} from './kurallar.ts';
import { SecimAlani, SureAlani, type RotaEkrani } from './ortak.tsx';

// 4523: seçili adımın en sık değişen alanları (istasyon, ayar ya da hazırlık, işlem) hattın hemen üstünde tek satırdır; panele inip
// kaydırmadan yazılır. Süreler paneldeki gibi parti ve adet başınadır; etiket yer için kısadır. Alanlar paneldekilerle aynı kayıt yolunu
// kullanır (aynı geri alma geçmişi). Atölye dışı adımda (fason, dış kontrol) istasyon ve süre yoktur; ayrıntı paneldedir.
export function HizliSatir({ r, urunId, a, miktar }: { r: RotaEkrani; urunId: string; a: Adim; miktar: number }) {
  const dz = r.duzen;
  const { h } = dz;
  const { bildir } = useBildirim();
  const liste = sirali(dz.adimlar(urunId));
  const idx = liste.findIndex((x) => x.id === a.id);
  const sonraki = liste[idx + 1];
  const op = h.op.get(a.opId);
  const disarida = fasonMu(a) || disKontrolMu(a);
  const birim = h.malzeme.get(urunId)?.unit ?? '';
  const yaz = (f: (x: Adim) => Adim, metin: string) => { dz.degistir(urunId, (l) => adimGuncelle(l, a.id, f), metin); };
  const istasyonlar = [...h.istasyon.values()].filter((x) => x.aktif || x.id === a.stationId);
  const sec = (x: Adim) => { r.sec({ tur: 'adim', urunId, adimId: x.id, seq: x.seq, miktar }); };
  const tasi = (yon: -1 | 1) => { dz.tasi(urunId, (l) => seritteKaydir(l, a.id, yon), `Adım ${yon < 0 ? 'öne' : 'geriye'} taşındı`); };
  const sil = () => {
    if (!dz.degistir(urunId, (l) => adimSil(l, a.id), `OP ${String(statuNo(a))} silindi`)) return;
    r.sec(null);
    bildir('bilgi', `${adimAdi(a)} silindi.`, { eylem: { etiket: 'Geri al', yap: () => { dz.geriAl(urunId, 'geri'); } } });
  };
  const ogeler: MenuOgesi[] = [
    { anahtar: 'one', baslik: 'Öne taşı', simge: 'chev-left', sec: () => { tasi(-1); }, pasif: seritKomsusu(liste, a.id, -1) === null, pasifNedeni: 'Şeridin ilk adımı' },
    { anahtar: 'geri', baslik: 'Geriye taşı', simge: 'chev-right', sec: () => { tasi(1); }, pasif: seritKomsusu(liste, a.id, 1) === null, pasifNedeni: 'Şeridin son adımı' },
    { anahtar: 'ekle', baslik: 'Sonrasına adım', simge: 'plus', sec: () => { r.sec({ tur: 'adimEkle', urunId, sonraId: a.id }); r.paletAc(); } },
    { anahtar: 'sil', baslik: 'Adımı sil', simge: 'trash', ton: 'tehlike', sec: sil },
  ];
  return (
    <div className="tc-rr1-hizli" role="group" aria-label={`${adimAdi(a)} hızlı düzenleme`} data-parca="hizli-satir">
      <b className="tc-rr1-hizli-ad" title={op?.name}>{operasyonKodu(liste, a, op) ?? 'Adım'}{'\u00a0·\u00a0'}{a.opNo === null ? 'yeni' : `OP\u00a0${String(a.opNo)}`}<small>{op?.name ?? 'Operasyon seç'}</small></b>
      {disarida ? (
        <span className="tc-rr1-ipucu">{fasonMu(a) ? 'Fason adım: firma ve termin panelde.' : 'Dış kontrol: bekleme panelde.'}</span>
      ) : (
        <>
          <SecimAlani etiket="İstasyon" deger={a.stationId ?? ''} bos="Seç…"
            secenekler={istasyonlar.map((x) => ({ deger: x.id, baslik: `${x.code} ${x.name}` }))}
            yaz={(v) => { yaz((x) => istasyonYaz(x, v || null), 'İstasyon değişti'); }} />
          {/* Toplam hazırlık (hazırlık + ayar) her adımda aynı etiketle; ayrımı paneldedir. Sunucunun kuralı: ayar işaretliyse fark ayara yazılır. */}
          <SureAlani key={`haz${a.id}`} etiket="Hazırlık" dk={a.setup} yaz={(v) => { yaz((x) => sureYaz(x, 'setup', v), 'Hazırlık süresi değişti'); }} />
          <SureAlani key={`isl${a.id}`} etiket={`İşlem/${birim || 'adet'}`} dk={a.proc}
            yaz={(v) => { yaz((x) => sureYaz(x, 'proc', v), 'İşlem süresi değişti'); }} />
        </>
      )}
      <span className="tc-rr1-hizli-eylem">
        <Dugme tur="ikincil" simge="chev-right" disabled={!sonraki} onClick={() => { if (sonraki) sec(sonraki); }}
          aria-label={sonraki ? `Sonraki adım: ${adimAdi(sonraki)}` : 'Sonraki adım yok'}>
          {sonraki ? adimAdi(sonraki) : 'Son adım'}
        </Dugme>
        <Menu etiket="Adım işlemleri" ogeler={ogeler} ipucu="Kısayol: Delete siler, Alt+ok adım seçer, Alt+Shift+ok taşır, Ctrl+Z geri alır" />
      </span>
    </div>
  );
}
