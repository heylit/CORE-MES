// Sevkiyat listesinde bir aracın grubu: başlıkta özet ve yük, altında sırasıyla durakları.
// Durağın tek denetimi ⋯ menüsüdür (3489 b): başka araca ver, havuza al, sıra ve iş işlemleri. Sütunlar arası sürükleme de işi taşır.
import { Fragment, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { duraklaraAyir } from '#paylasilan/sevk-duragi.ts';
import type { Amac, Arac, Is, Nokta, PlanRotasi, RotaOgesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, Rozet } from '../../ortak/arayuz/index.ts';
import { agirlikMetni, ARAC_TURU_ADI, durakYukMetinleri, paraMetni, rotaKilometresi, saatMetni, sayiMetni, tarihMetni } from './bicim.ts';
import { malVeNo, type IsKalemleri } from './duraklar.ts';
import { DurakPaletiAlani } from './DurakPaleti.tsx';
import { araDonusMu, yukTepesi } from './rota-duzeni.ts';
import { SurucuBaglantisi } from './SurucuBaglantisi.tsx';

export type Surukleme = { tur: 'is'; isId: number; aracId: number | null; sira: number } | { tur: 'ara-donus'; aracId: number; sira: number };
export const SURUKLEME_TURU = 'application/x-tmi-sevkiyat';
export const suruklemeOku = (e: DragEvent): Surukleme | null => {
  try { return JSON.parse(e.dataTransfer.getData(SURUKLEME_TURU)) as Surukleme; } catch { return null; }
};
export const suruklemeBaslat = (e: DragEvent, veri: Surukleme) => { e.dataTransfer.setData(SURUKLEME_TURU, JSON.stringify(veri)); e.dataTransfer.effectAllowed = 'move'; };

// İş verilemeyen araçlar ve kısa nedeni; seçenekte adının yanında yazar.
type KapaliAraclar = ReadonlyMap<number, string>;
const kapaliEki = (kapali: KapaliAraclar | undefined, id: number): string => { const neden = kapali?.get(id); return neden === undefined ? '' : ` (${neden})`; };

// İşin aracı: elle dağıtmanın tek denetimi. "yok" atanmamışlar demektir.
export function AracSecimi({ isAdi, aracId, araclar, kapali, sec }: { isAdi: string; aracId: number | null; araclar: readonly Arac[]; kapali?: KapaliAraclar | undefined; sec: (aracId: number | null) => void }) {
  return (
    <select className="tc-sevkiyat-menu tc-sevkiyat-arac-secimi" aria-label={`${isAdi} işinin aracı`} value={aracId === null ? 'yok' : String(aracId)}
      onChange={(e) => sec(e.target.value === 'yok' ? null : Number(e.target.value))}>
      <option value="yok">{aracId === null ? 'Araç seç…' : 'Havuza al'}</option>
      {araclar.map((a) => <option key={a.id} value={a.id} disabled={kapali?.has(a.id)}>{a.ad}{kapaliEki(kapali, a.id)}</option>)}
    </select>
  );
}

export interface AracRotasiIslemleri {
  sec: () => void; kilit: () => void;
  isiTasi: (isId: number, hedefAracId: number | null, sira?: number) => void;
  siraDegistir: (eskiSira: number, yeniSira: number) => void;
  araDonusEkle: (sira: number) => void; araDonusSil: (sira: number) => void;
  sabitle: (is: Is, aracId: number | null) => void;
  duzenle: (is: Is) => void; iptalEt: (is: Is) => void;
  // Onaylı planda: teslim sonucu, yapılamadı (not sorulur), sonucu geri al, yeniden aç.
  durumDegistir: (is: Is, durum: 'tamamlandi' | 'yapilamadi' | 'havuzda' | 'yolda') => void;
}

export interface AracRotasiOzellikleri {
  arac: Arac; renk: number; rota: PlanRotasi | undefined; secili: boolean; vurgulu: string | null;
  isler: ReadonlyMap<number, Is>; noktalar: ReadonlyMap<number, Nokta>; kalemler: IsKalemleri; araclar: readonly Arac[]; kapali?: KapaliAraclar;
  duzenlenebilir: boolean; isYazabilir: boolean; tarih: string; amac: Amac;
  // Onaylı planda durakların sonucu (iş başına) ve sonucu işaretleme yetkisi; taslakta null.
  sonuclar: ReadonlyMap<number, { sonuc: 'tamamlandi' | 'yapilamadi'; not: string | null }> | null; sonucYazabilir: boolean;
  // Boş düzenlenebilir araçta iş vermenin yolu; verilmezse havuzlu gün planının yolu yazar.
  bosMetin?: string;
  islem: AracRotasiIslemleri;
  // Aracın şoförü, çıkış saati ve yola çıkışı.
  sefer: ReactNode;
  // Tüm işler kalemi taşıyan işin tetik düğmesi (960); iki uçlu işte bırakış satırında.
  tetik?: (is: Is) => ReactNode;
}

const TESLIM_ADI: Record<Is['tur'], string> = { teslimat: 'Teslim edildi', alim: 'Alındı', aktarma: 'Tamamlandı' };

// Onaylı plandaki durağın durumu: sonuç yoksa yoldadır (işaretlenir); yapılamayan iş havuza döner ya da başka plana girer.
function DurakSonucu({ is, sonuc, yazabilir, degistir, birincil }: {
  is: Is; sonuc: { sonuc: 'tamamlandi' | 'yapilamadi'; not: string | null } | undefined; yazabilir: boolean; birincil: boolean;
  degistir: (durum: 'tamamlandi' | 'yapilamadi' | 'havuzda' | 'yolda') => void;
}) {
  if (!sonuc && is.durum === 'yolda') {
    return yazabilir ? (
      <span className="tc-sevkiyat-sonuc-dugmeleri">
        <Dugme tur={birincil ? 'birincil' : 'ikincil'} simge="check" onClick={() => degistir('tamamlandi')}>{TESLIM_ADI[is.tur]}</Dugme>
        <Dugme simge="x" onClick={() => degistir('yapilamadi')}>Yapılamadı</Dugme>
      </span>
    ) : <Rozet ton="bilgi">Yolda</Rozet>;
  }
  const geriAlinir = yazabilir && sonuc !== undefined && (is.durum === 'havuzda' || is.durum === 'tamamlandi');
  const rozet = !sonuc ? <Rozet ton="pasif">Havuza döndü</Rozet>
    : sonuc.sonuc === 'tamamlandi' ? <Rozet ton="tamam">{TESLIM_ADI[is.tur]}</Rozet>
      : <Rozet ton="hata">Yapılamadı{sonuc.not ? `: ${sonuc.not}` : ''}{is.durum === 'havuzda' ? ' · havuzda' : is.durum === 'tamamlandi' ? '' : ' · yeniden planlandı'}</Rozet>;
  return (
    <span className="tc-sevkiyat-sonuc-dugmeleri">
      {rozet}
      {(geriAlinir || (yazabilir && is.durum === 'tamamlandi')) && (
        <select className="tc-sevkiyat-menu tc-sevkiyat-menu-kucuk" value="" aria-label="Sonuç işlemleri" title="Sonucu geri al ya da yeniden aç"
          onChange={(e) => { const v = e.target.value; if (v === 'yolda' || v === 'havuzda') degistir(v); }}>
          <option value="">⋯</option>
          {geriAlinir && <option value="yolda">Sonucu geri al (yolda)</option>}
          {is.durum === 'tamamlandi' && <option value="havuzda">Yeniden aç (havuza al)</option>}
        </select>
      )}
    </span>
  );
}

// Bilinmeyen kalem varsa doluluk çizilmez: kısa çubuk araçta yer varmış gibi görünürdü.
function Olcer({ bilinen, kapasite, birim, bilinmeyen, ad, adi }: { bilinen: number; kapasite: number; birim: string; bilinmeyen: number; ad: string; adi: string }) {
  if (bilinmeyen > 0) {
    return (
      <span className="tc-sevkiyat-olcer" data-eksik>
        {bilinen > 0 ? `en az ${sayiMetni(bilinen)} / ${sayiMetni(kapasite)} ${birim} · ${bilinmeyen} kalemin ${adi} bilinmiyor` : `${ad} bilinmiyor`}
      </span>
    );
  }
  return (
    <label className="tc-sevkiyat-olcer">
      <span>{sayiMetni(bilinen)}/{sayiMetni(kapasite)} {birim}</span>
      <meter min={0} max={Math.max(1, kapasite)} high={kapasite * 0.95} optimum={0} value={Math.min(bilinen, kapasite)} />
    </label>
  );
}
const kalanMetni = (bilinen: number, bilinmeyen: number, birim: string, ad: string) =>
  (bilinmeyen === 0 ? `${sayiMetni(Math.max(0, bilinen))} ${birim}` : bilinen > 0 ? `en az ${sayiMetni(bilinen)} ${birim}` : `${ad} bilinmiyor`);

const pencereMetni = (bas: string | null, son: string | null) => (bas && son ? `${bas}–${son}` : '');

export function AracRotasi({ arac, renk, rota, secili, vurgulu, isler, noktalar, kalemler, araclar, kapali, duzenlenebilir, isYazabilir, tarih, amac, sonuclar, sonucYazabilir, islem, sefer, tetik, bosMetin }: AracRotasiOzellikleri) {
  const ogeler = rota?.ogeler ?? [], hesap = rota?.hesap ?? null;
  // Hesap satırları işin ucuyla eşlenir; ara dönüşler sırasıyla.
  const durakBul = new Map((hesap?.duraklar ?? []).filter((d) => d.isId !== null).map((d) => [`${d.isId}:${d.alis}`, d]));
  const donusler = (hesap?.duraklar ?? []).filter((d) => d.isId === null);
  const uyariSayisi = (hesap?.uyarilar.length ?? 0) + (hesap?.duraklar.filter((d) => d.uyarilar.length).length ?? 0);
  // Kırmızı onayı durduran engeldir; tahmini yolun saat uyarısı durdurmaz.
  const uyariTonu = hesap?.kurallaraUygun === true ? 'uyari' : undefined;
  let donusNo = 0;
  const kapasite = Number(arac.kapasiteKilogram);
  // 4935: aynı adrese art arda giden işler tek duraktır; numarayı ilki taşır. Taşıma, sonuç ve iptal iş başına kalır.
  const duraklar = duraklaraAyir(ogeler, isler), durakSayisi = duraklar.length;
  const durakYeri = new Map(duraklar.flatMap((d, i) => d.siralar.map((sira, n) => [sira, { no: i + 1, devam: n > 0, ortak: d.isler.length > 1, durak: d, sirasi: n }] as const)));
  // Harita paketi yokken hesap gelmez; yük çubuğu atanmış işlerden sayılır.
  const yuk = hesap ? { kilogram: hesap.enCokKilogram, palet: hesap.enCokPalet, bilinmeyenKilogram: hesap.bilinmeyenKilogram, bilinmeyenPalet: hesap.bilinmeyenPalet } : yukTepesi(ogeler, (id) => isler.get(id));
  // Tek birincil düğme: araç yola çıkana kadar "Yola çıktı", sonra sonucu girilen satırlar arasında (bırakış, alımda alış) sıradaki ilk durak.
  const sonucSatiriMi = (alis: boolean, is: Is) => !alis || is.tur === 'alim';
  const siradakiSonuc = sonuclar && rota?.yolaCikis != null ? ogeler.flatMap((o) => {
    if (araDonusMu(o)) return [];
    const x = isler.get(o.isId);
    return x && sonucSatiriMi(o.alis, x) ? [x] : [];
  }).find((x) => x.durum === 'yolda' && !sonuclar.has(x.id))?.id ?? null : null;

  const menu = (sira: number, is: Is, ad: string) => (
    <select className="tc-sevkiyat-menu tc-sevkiyat-menu-kucuk" value="" title="Sırayı değiştir, sabitle, düzenle" aria-label={`${ad} durağı işlemleri`}
      onChange={(e) => {
        const v = e.target.value;
        if (v === 'yukari') islem.siraDegistir(sira, sira - 1);
        else if (v === 'asagi') islem.siraDegistir(sira, sira + 2);
        else if (v === 'ara-donus') islem.araDonusEkle(sira);
        else if (v === 'sabitle') islem.sabitle(is, is.sabitAracId === arac.id ? null : arac.id);
        else if (v === 'duzenle') islem.duzenle(is);
        else if (v === 'iptal') islem.iptalEt(is);
        else if (v === 'havuz') islem.isiTasi(is.id, null);
        else if (v.startsWith('arac:')) islem.isiTasi(is.id, Number(v.slice(5)));
      }}>
      <option value="">⋯</option>
      <optgroup label="Araç">
        {araclar.filter((a) => a.id !== arac.id).map((a) => <option key={a.id} value={`arac:${a.id}`} disabled={kapali?.has(a.id)}>{a.ad} aracına ver{kapaliEki(kapali, a.id)}</option>)}
        <option value="havuz">Havuza al</option>
      </optgroup>
      <optgroup label="Sıra">
        {sira > 0 && <option value="yukari">Yukarı al</option>}
        {sira < ogeler.length - 1 && <option value="asagi">Aşağı al</option>}
        {sira > 0 && <option value="ara-donus">Önce fabrikaya dön (yeni sefer)</option>}
      </optgroup>
      {isYazabilir && (
        <optgroup label="İş">
          <option value="sabitle">{is.sabitAracId === arac.id ? 'Sabitlemeyi kaldır' : 'Bu araca sabitle'}</option>
          <option value="duzenle">Düzenle</option>
          <option value="iptal">İptal et</option>
        </optgroup>
      )}
    </select>
  );
  const tusla = (e: KeyboardEvent, sira: number, oge: RotaOgesi) => {
    if (!duzenlenebilir || e.target !== e.currentTarget) return;
    if (e.altKey && e.key === 'ArrowUp' && sira > 0) { e.preventDefault(); islem.siraDegistir(sira, sira - 1); }
    else if (e.altKey && e.key === 'ArrowDown' && sira < ogeler.length - 1) { e.preventDefault(); islem.siraDegistir(sira, sira + 2); }
    else if (e.key === 'Delete' && !araDonusMu(oge)) { e.preventDefault(); islem.isiTasi(oge.isId, null); }
  };
  const birak = (e: DragEvent, sira?: number) => {
    const veri = suruklemeOku(e); if (!veri || !duzenlenebilir) return;
    e.preventDefault(); e.stopPropagation();
    if (veri.tur === 'ara-donus') { if (veri.aracId === arac.id) islem.siraDegistir(veri.sira, sira ?? ogeler.length); return; }
    if (veri.aracId === arac.id && sira !== undefined) islem.siraDegistir(veri.sira, sira);
    else islem.isiTasi(veri.isId, arac.id, sira);
  };
  const uzerinde = (e: DragEvent) => { if (duzenlenebilir && e.dataTransfer.types.includes(SURUKLEME_TURU)) e.preventDefault(); };

  return (
    <section className="tc-sevkiyat-arac" data-renk={renk} data-secili={secili || undefined} data-bos={!ogeler.length || undefined} aria-label={arac.ad}
      onDragOver={uzerinde} onDrop={(e) => birak(e)}>
      <header className="tc-sevkiyat-arac-baslik">
        <button type="button" className="tc-sevkiyat-arac-adi" aria-pressed={secili} onClick={islem.sec} title={secili ? 'Haritada bütün araçları göster' : 'Haritada bu aracı öne çıkar'}>
          <i className="tc-sevkiyat-renk" aria-hidden="true" />
          <span className="tc-sevkiyat-arac-adi-metni">
            <b>{arac.ad}</b> <em>{ARAC_TURU_ADI[arac.tur]}{arac.plaka === null ? '' : ` · ${arac.plaka}`}{rota?.kilitli ? ' · kilitli' : ''}</em>
            <small>
              {hesap ? `${saatMetni(hesap.cikis)}–${saatMetni(hesap.donus)} · ${durakSayisi} durak · ${rotaKilometresi(hesap)}` : ogeler.length ? `${durakSayisi} durak` : `Boş · müsait ${arac.musaitBaslangic}–${arac.musaitBitis}`}
              {hesap && amac === 'maliyet' && hesap.maliyet !== null ? ` · ${hesap.yaklasik ? '~' : ''}${paraMetni(hesap.maliyet)}` : ''}
              {hesap && hesap.seferler.length > 1 ? ` · ${hesap.seferler.length} sefer` : ''}
            </small>
          </span>
        </button>
        {uyariSayisi > 0 && <Rozet ton={uyariTonu ?? 'hata'}>{uyariSayisi} {uyariTonu === undefined ? 'engel' : 'uyarı'}</Rozet>}
        {hesap && hesap.seferler.length > 0 && <SurucuBaglantisi arac={arac} seferler={hesap.seferler} noktalar={noktalar} tarih={tarih} amac={amac} />}
        {duzenlenebilir && ogeler.length > 0 && (
          <Dugme simge="lock" aria-pressed={rota?.kilitli ?? false} aria-label={rota?.kilitli ? `${arac.ad} kilidini aç` : `${arac.ad} rotasını kilitle`}
            title={rota?.kilitli ? 'Kilitli: otomatik dağıtma bu rotaya dokunmaz. Açmak için tıklayın.' : 'Kilitle: otomatik dağıtma bu rotaya dokunmasın'} onClick={islem.kilit} />
        )}
      </header>
      {sefer}
      {ogeler.length > 0 && (
        <div className="tc-sevkiyat-arac-yuk">
          <Olcer bilinen={yuk.kilogram} kapasite={kapasite} birim="kg" bilinmeyen={yuk.bilinmeyenKilogram} ad="ağırlık" adi="ağırlığı" />
          <Olcer bilinen={yuk.palet} kapasite={arac.kapasitePalet} birim="palet" bilinmeyen={yuk.bilinmeyenPalet} ad="palet" adi="paleti" />
        </div>
      )}
      {hesap?.uyarilar.map((u) => <p key={u} className="tc-sevkiyat-uyari" data-ton={uyariTonu}>{u}</p>)}
      {ogeler.length > 0 ? (
        <ol className="tc-sevkiyat-duraklar">
          <li className="tc-sevkiyat-fabrika-satiri"><time>{hesap ? saatMetni(hesap.seferler[0]?.cikis ?? hesap.cikis) : '--:--'}</time> Fabrikadan çıkış</li>
          {ogeler.map((oge, sira) => {
            if (araDonusMu(oge)) {
              const donus = donusler[donusNo++];
              return (
                <li key={`d${sira}`} className="tc-sevkiyat-durak" data-tur="ara-donus" draggable={duzenlenebilir} tabIndex={0}
                  onKeyDown={(e) => tusla(e, sira, oge)} onDragStart={(e) => suruklemeBaslat(e, { tur: 'ara-donus', aracId: arac.id, sira })}
                  onDragOver={uzerinde} onDrop={(e) => birak(e, sira)}>
                  <span className="tc-sevkiyat-durak-no">↩</span>
                  <span className="tc-sevkiyat-durak-adi">Fabrikaya dönüş, yeni sefer<em>{donus ? `${saatMetni(donus.varis)} varış · ${saatMetni(donus.ayrilis)} çıkış` : ''}</em></span>
                  {duzenlenebilir && <Dugme simge="x" aria-label="Ara dönüşü kaldır" onClick={() => islem.araDonusSil(sira)} />}
                </li>
              );
            }
            const is = isler.get(oge.isId); if (!is) return <Fragment key={`y${sira}`} />;
            const { no: durakNo, devam, ortak, durak, sirasi } = durakYeri.get(sira)!;
            // Palet durağın ilk kaleminde bir kez girilir; al-bırak işi iki durakta geçtiği için kendi sayısını taşır.
            const paletli = isYazabilir ? durak.isler.filter((x) => x.tur !== 'aktarma') : [];
            const yuku = paletli.includes(is) ? agirlikMetni(is.agirlikKilogram) : durakYukMetinleri(durak.isler)[sirasi];
            const hesapDuragi = durakBul.get(`${oge.isId}:${oge.alis}`), onaySaati = rota?.onaySaatleri?.[sira] ?? null;
            const nokta = noktalar.get((oge.alis ? is.alisNoktasiId : is.birakisNoktasiId) ?? -1);
            const ad = nokta?.ad ?? '?';
            const pencere = oge.alis ? pencereMetni(is.alisEnErken, is.alisEnGec) : pencereMetni(is.birakisEnErken, is.birakisEnGec);
            const karsi = is.tur === 'aktarma' ? noktalar.get((oge.alis ? is.birakisNoktasiId : is.alisNoktasiId) ?? -1)?.ad : null;
            // Durağın satırları aynı firmayı taşır; taşınan malın hangisi olduğu kalemiyle okunur.
            const { mal, no: malNo } = malVeNo(is, kalemler);
            const ayrinti = [
              devam ? 'aynı durak' : ortak ? mal : '',
              ortak ? malNo : '',
              `${oge.alis ? 'al' : 'bırak'} · ${yuku}`,
              pencere ? `pencere ${pencere}` : '',
              karsi ? (oge.alis ? `→ ${karsi}` : `← ${karsi}`) : '',
              is.belgeNo ?? '',
              is.sabitAracId === arac.id ? 'sabit' : '',
              is.istenenTarih < tarih ? `gecikmiş · istenen ${tarihMetni(is.istenenTarih)}` : '',
              is.yapilamadiSayisi > 0 && !sonuclar ? `${is.yapilamadiSayisi + 1}. deneme` : '',
              hesapDuragi && hesapDuragi.bekleme > 0.5 ? `${Math.round(hesapDuragi.bekleme)} dk bekler` : '',
            ].filter(Boolean).join(' · ');
            return (
              <li key={`${is.id}:${oge.alis}`} className="tc-sevkiyat-durak" data-tur={oge.alis ? 'al' : 'birak'} data-devam={devam || undefined} data-uyari={hesapDuragi?.uyarilar.length ? true : undefined}
                data-vurgu={vurgulu === `${arac.id}|${is.id}` || undefined} draggable={duzenlenebilir} tabIndex={0} onKeyDown={(e) => tusla(e, sira, oge)}
                onDragStart={(e) => suruklemeBaslat(e, { tur: 'is', isId: is.id, aracId: arac.id, sira })} onDragOver={uzerinde} onDrop={(e) => birak(e, sira)}
                title={hesapDuragi ? `Bu duraktan sonra araçta ${kalanMetni(hesapDuragi.yukKilogram, hesapDuragi.bilinmeyenKilogram, 'kg', 'ağırlık')}, ${kalanMetni(hesapDuragi.yukPalet, hesapDuragi.bilinmeyenPalet, 'palet', 'palet')}` : undefined}
                aria-label={`${durakNo}. ${oge.alis ? 'al' : 'bırak'} ${ad}${hesapDuragi ? ` ${saatMetni(hesapDuragi.baslama)}` : ''}`}>
                <span className="tc-sevkiyat-durak-no">{devam ? '' : durakNo}<i>{oge.alis ? '↑' : '↓'}</i></span>
                <span className="tc-sevkiyat-durak-adi">
                  {devam ? mal : ad}
                  <em>{ayrinti}</em>
                  {paletli[0] === is && <DurakPaletiAlani ad={ad} isler={paletli} />}
                  {onaySaati && hesapDuragi && Math.abs(onaySaati.varis - hesapDuragi.varis) >= 1 && <em>güncel hesapla varış {saatMetni(hesapDuragi.varis)} (tanımlar onaydan sonra değişti)</em>}
                  {hesapDuragi?.uyarilar.map((u) => <strong key={u} className="tc-sevkiyat-uyari" data-ton={uyariTonu}>{u}</strong>)}
                </span>
                <time title={onaySaati ? 'Onayda kaydedilen varış' : 'Tahmini varış'}>{onaySaati ? saatMetni(onaySaati.varis) : hesapDuragi ? saatMetni(hesapDuragi.baslama) : '--:--'}</time>
                {(!oge.alis || is.tur === 'alim') && tetik?.(is)}
                {duzenlenebilir && menu(sira, is, ad)}
                {/* İki uçlu işin sonucu bırakış satırında girilir; alımın tek ucu alıştır. */}
                {sonuclar && (sonucSatiriMi(oge.alis, is) ? (
                  <DurakSonucu is={is} sonuc={sonuclar.get(is.id)} yazabilir={sonucYazabilir} birincil={is.id === siradakiSonuc} degistir={(durum) => islem.durumDegistir(is, durum)} />
                ) : <span className="tc-sevkiyat-sonuc-dugmeleri"><Rozet ton="pasif">Sonuç bırakışta</Rozet></span>)}
              </li>
            );
          })}
          <li className="tc-sevkiyat-fabrika-satiri"><time>{hesap ? saatMetni(hesap.donus) : '--:--'}</time> Fabrikaya dönüş</li>
        </ol>
      ) : duzenlenebilir ? (
        <p className="tc-sevkiyat-ince">{bosMetin ?? `Havuzdaki işin “Araç seç…” kutusundan ${arac.ad} seçin ya da işi bu sütuna sürükleyin.`}</p>
      ) : null}
    </section>
  );
}
