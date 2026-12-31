import { useEffect, useId, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MUAYENE_YAPAN_ADLARI } from '#paylasilan/kaynakta-muayene.ts';
import type { MuayeneAyrintisi, MuayeneKararSatiri, MuayeneSatiri } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { tesisGunBasi, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { CokSatir, Bant, Dugme, DurumKutusu, Girdi, KayitHatasi, OnayPenceresi, Pencere, Rozet, Secim, useBildirim } from '../../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../../ortak/veri/api.ts';
import { useOturum } from '../../../../../ortak/veri/oturum.ts';
import { KararBelgeleri, useKaynaktaMuayene, useMuayeneKomutu } from '../../../../uretim-emirleri/disari.ts';
import { GIRIS_ANAHTARI } from '../../bugun/GirisKarari.tsx';
import { trd } from '../../bicim.ts';
import { SonIs, useAcilisKilidi, useKapatmaSorusu, useTekYazim, useVeSiradaki, type PanelAkisi } from '../../is-akisi.tsx';
import { kararIhlali, sayiOku } from './kurallar.ts';
import { bugun, planMetni, randevuMetni, yerMetni, type MuayeneIsi } from './satirlar.tsx';

interface Ortak { kapat: () => void; gec: (is: MuayeneIsi) => void }

// 5526: muayenenin randevusu ve kararı. Pencere kaydın güncel hâlini kendisi okur; iki iş arasında yazılı bağla geçilir.
export function MuayenePenceresi({ isEmriId, ilk, kapat, bitti }: { isEmriId: number; ilk: MuayeneIsi; kapat: () => void; bitti?: PanelAkisi['bitti'] }) {
  const [is, isYaz] = useState(ilk);
  const q = useKaynaktaMuayene(isEmriId);
  if (q.data === undefined) {
    return (
      <Pencere acik tur="yan" kapat={kapat} baslik="Kaynağında muayene">
        {q.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Muayene okunamadı.')} yenile={() => { void q.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />}
      </Pencere>
    );
  }
  return is === 'randevu' && !q.data.satir.bitti ? <Randevu a={q.data} kapat={kapat} gec={isYaz} /> : <Karar a={q.data} kapat={kapat} gec={isYaz} bitti={bitti} />;
}

const adimAdi = (m: MuayeneSatiri): string => `${m.emirNo} · Op ${String(m.opNo)}`;
function Ozet({ m }: { m: MuayeneSatiri }) {
  return (
    <dl className="tc-km-gkk-bilgi">
      <div><dt>Parça</dt><dd><b>{m.parcaNo}</b> {m.parcaAd}</dd></div>
      <div><dt>Muayene bekleyen</dt><dd><b>{m.bekleyen} adet</b>{m.bekleyen !== m.toplam && ` / toplam ${String(m.toplam)}`}</dd></div>
      <div><dt>Nerede</dt><dd>{yerMetni(m)}</dd></div>
      <div><dt>Kim yapar</dt><dd>{MUAYENE_YAPAN_ADLARI[m.yapan]}</dd></div>
      <div><dt>Planlanan</dt><dd>{planMetni(m)}</dd></div>
      {m.haberTarihi !== null && m.yapan !== 'kalite' && <div><dt>En geç haber</dt><dd>{trd(m.haberTarihi)}</dd></div>}
    </dl>
  );
}
function Gecis({ metin, eylem, yap }: { metin: string; eylem: string; yap: () => void }) {
  return <p className="tc-km-mua-gecis"><span>{metin}</span> <button type="button" onClick={yap}>{eylem}</button></p>;
}
function NedenPenceresi({ baslik, onayMetni, aciklama, hata, yukleniyor, onayla, vazgec }: {
  baslik: string; onayMetni: string; aciklama: ReactNode; hata: string | null; yukleniyor: boolean; onayla: (neden: string) => void; vazgec: () => void;
}) {
  const [neden, nedenYaz] = useState('');
  const [denendi, denendiYaz] = useState(false);
  const bos = neden.trim() === '';
  return (
    <OnayPenceresi acik baslik={baslik} onayMetni={onayMetni} tehlikeli yukleniyor={yukleniyor} vazgec={vazgec} onayla={() => { denendiYaz(true); if (!bos) onayla(neden.trim()); }}>
      <div className="tc-km-gkk-alanlar">
        <p>{aciklama}</p>
        <CokSatir etiket="Neden" rows={2} maxLength={500} value={neden} hata={denendi && bos ? 'Nedenini yazın.' : undefined} onChange={(e) => { nedenYaz(e.target.value); }} />
        <KayitHatasi ileti={hata} />
      </div>
    </OnayPenceresi>
  );
}

function Randevu({ a, kapat, gec }: { a: MuayeneAyrintisi } & Ortak) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const formKimligi = useId();
  const m = a.satir;
  const once = m.randevu;
  const [ilk] = useState(() => {
    const [gun = '', saat = ''] = once?.an ? tesisSaati(Date.parse(once.an)).split(' ') : [];
    return { cagri: once?.cagri ?? bugun(), gun, saat, gelecek: once?.gelecek ?? '', not: once?.aciklama ?? '' };
  });
  const [r, rYaz] = useState(ilk);
  const [denendi, denendiYaz] = useState(false);
  const [iptal, iptalYaz] = useState(false);
  const komut = useMuayeneKomutu(m.isEmriId);
  const iptalKomutu = useMuayeneKomutu(m.isEmriId);
  const degisti = (Object.keys(ilk) as (keyof typeof ilk)[]).some((k) => r[k] !== ilk[k]);
  const gecis = useKapatmaSorusu(degisti, () => { gec('karar'); });
  // Formun açıldığı randevu: arada başkası yazdıysa ayrıntı yenilenir ama ikinci basış onun randevusunun üstüne yazmaz.
  const [sonSira] = useState(a.randevular.at(-1)?.sira ?? 0);
  const al = (k: keyof typeof ilk) => (e: { target: { value: string } }) => { rYaz((x) => ({ ...x, [k]: e.target.value })); };
  const eksik = {
    cagri: r.cagri === '' ? 'Çağrı tarihini yazın.' : undefined,
    gun: r.gun === '' ? 'Günü seçin.' : r.gun < bugun() ? 'Gün geçmişte.' : undefined,
    saat: r.saat === '' ? 'Saati yazın.' : undefined, gelecek: r.gelecek.trim() === '' ? 'Kimin geleceğini yazın.' : undefined,
  };
  const h = (k: keyof typeof eksik): string | undefined => (denendi ? eksik[k] : undefined);
  const yenile = () => { void istemci.invalidateQueries({ queryKey: GIRIS_ANAHTARI }); };
  const kaydet = () => {
    denendiYaz(true);
    if (Object.values(eksik).some(Boolean) || komut.isPending) return;
    const [saat = 0, dakika = 0] = r.saat.split(':').map(Number);
    const an = new Date(tesisGunBasi(r.gun) + (saat * 60 + dakika) * 60_000).toISOString();
    komut.mutate({ tur: 'randevu', govde: { sonSira, cagri: r.cagri, an, gelecek: r.gelecek.trim(), aciklama: r.not.trim() || null } }, {
      onSuccess: () => { yenile(); bildir('tamam', `${adimAdi(m)}: randevu ${randevuMetni(an)}.`); kapat(); },
    });
  };
  const gecmis = a.randevular.filter((x) => x.sira !== once?.sira);
  const son = a.randevular.at(-1);
  const kim = son?.yazan ? `; yazan ${son.yazan}` : '';
  const arada = son === undefined || son.sira === sonSira ? '' : son.hal === 'iptal' ? ` Randevu iptal edildi${kim}.` : ` Şimdiki randevu ${[son.an === null ? '' : randevuMetni(son.an), son.gelecek].filter(Boolean).join(', ')}${kim}.`;
  return (
    <>
      <Pencere acik tur="yan" kapat={() => { if (!komut.isPending) kapat(); }} degisti={degisti} baslik={`Randevu · ${adimAdi(m)}`}
        alt={<>{once !== null && <Dugme onClick={() => { iptalYaz(true); }}>Randevuyu iptal et</Dugme>}
          <Dugme tur="birincil" type="submit" form={formKimligi} yukleniyor={komut.isPending}>{once === null ? 'Randevuyu kaydet' : 'Randevuyu değiştir'}</Dugme></>}>
        <form id={formKimligi} className="tc-km-gkk-alanlar" noValidate onSubmit={(e) => { e.preventDefault(); kaydet(); }}>
          <Ozet m={m} />
          <Gecis metin={m.kararSayisi > 0 ? 'Kalan parçanın muayenesi yapıldıysa' : 'Muayene yapıldıysa'} eylem="Karar ver" yap={gecis.kapat} />
          <div className="tc-km-gkk-ikili">
            <Girdi etiket="Çağrı tarihi" type="date" value={r.cagri} hata={h('cagri')} onChange={al('cagri')} />
            <Girdi etiket="Randevu günü" type="date" value={r.gun} hata={h('gun')} onChange={al('gun')} />
            <Girdi etiket="Saat" type="time" value={r.saat} hata={h('saat')} onChange={al('saat')} />
          </div>
          {r.gun !== '' && m.bekleyen === 0 && m.planlanan !== null && m.planlanan > r.gun && <Bant ton="uyari">Plana göre parça {trd(m.planlanan)} gününde hazır; randevu daha önce. Randevu kendiliğinden değişmez.</Bant>}
          <Girdi etiket="Gelecek kişi ya da kuruluş" maxLength={200} value={r.gelecek} hata={h('gelecek')} onChange={al('gelecek')} />
          <CokSatir etiket="Not (isteğe bağlı)" rows={2} maxLength={500} value={r.not} onChange={al('not')} />
          <p className="tc-km-gkk-soluk">Program dışarıya ileti göndermez; çağrıyı siz yaparsınız, burada kaydedersiniz.</p>
          <KayitHatasi ileti={komut.isError ? `${hataIletisi(komut.error, 'Randevu yazılamadı; yeniden deneyin.')}${arada}` : null} />
          {gecmis.length > 0 && (
            <section><h4>Geçmiş</h4><ul className="tc-km-mua-gecmis">
              {gecmis.map((x) => <li key={x.sira}>{x.an === null ? '' : randevuMetni(x.an)}{x.gelecek && `, ${x.gelecek}`}{x.hal === 'iptal' ? ', iptal' : ''}{x.aciklama && ` (${x.aciklama})`}</li>)}
            </ul></section>
          )}
        </form>
      </Pencere>
      {iptal && (
        <NedenPenceresi baslik="Randevu iptal edilsin mi?" onayMetni="Randevuyu iptal et" aciklama={`${once?.an ? randevuMetni(once.an) : ''} randevusu kalkar, muayene bekler.`}
          hata={iptalKomutu.isError ? `${hataIletisi(iptalKomutu.error, 'Randevu iptal edilemedi.')}${arada}` : null} yukleniyor={iptalKomutu.isPending} vazgec={() => { iptalYaz(false); iptalKomutu.reset(); }}
          onayla={(neden) => { iptalKomutu.mutate({ tur: 'randevu-iptal', govde: { sonSira, neden } }, { onSuccess: () => { yenile(); bildir('tamam', `${adimAdi(m)}: randevu iptal edildi.`); kapat(); } }); }} />
      )}
      {gecis.soru}
    </>
  );
}

function Karar({ a, kapat, gec, bitti }: { a: MuayeneAyrintisi; bitti: PanelAkisi['bitti'] | undefined } & Ortak) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const kilitli = useAcilisKilidi();
  const veSiradaki = useVeSiradaki();
  const tek = useTekYazim();
  const formKimligi = useId();
  const oturumAdi = useOturum().data?.ad ?? '';
  const m = a.satir;
  const disaridan = m.yapan !== 'kalite';
  const [g, gYaz] = useState({ kabul: '', red: '', neden: '', kisi: disaridan ? '' : oturumAdi, kurulus: '', tarih: bugun(), not: '' });
  const [geri, geriYaz] = useState<MuayeneKararSatiri | null>(null);
  // Sıradaki iş belli olana kadar düğme kapalı kalır.
  const [sirada, siradaYaz] = useState(false);
  const komut = useMuayeneKomutu(m.isEmriId);
  const al = (k: keyof typeof g) => (e: { target: { value: string } }) => { gYaz((x) => ({ ...x, [k]: e.target.value })); };
  const firmada = m.yer === 'firmada';
  const kabul = sayiOku(g.kabul), red = sayiOku(g.red), kalan = m.bekleyen - kabul - red;
  const eksik = m.istenen.filter((b) => !a.belgeler.some((d) => d.belgeTuru === b));
  const ihlal = kararIhlali({ ...g, kabul, red }, { bekleyen: m.bekleyen, disaridan, eksik, bugun: bugun() });
  const yazildi = g.kabul !== '' || g.red !== '' || g.not !== '' || g.neden !== '';
  const cikis = useKapatmaSorusu(yazildi, kapat);
  const gecis = useKapatmaSorusu(yazildi, () => { gec('randevu'); });
  const kaydet = () => {
    if (ihlal !== null || kilitli || sirada || !tek.al()) return;
    komut.mutate({ tur: 'karar', govde: {
      bekleyen: m.bekleyen, kararNo: a.kararNo, kabul, red, muayeneEden: g.kisi.trim(), kurulus: g.kurulus.trim() || null, muayeneTarihi: g.tarih,
      hurdaNedeniKodu: red > 0 ? g.neden : null, aciklama: g.not.trim() || null,
    } }, {
      onSuccess: (c) => {
        const bekler = c.ayrinti.satir.bekleyen;
        const ileti = `${adimAdi(m)}: ${[kabul > 0 && `${String(kabul)} kabul`, red > 0 && `${String(red)} ret ${firmada ? 'için uygunsuzluk açıldı' : 'kalite kararına ayrıldı'}`, bekler > 0 && `${String(bekler)} adet bekler`].filter(Boolean).join(', ')}${c.uyari === null ? '' : `. ${c.uyari}`}`;
        const ton = c.uyari === null ? 'tamam' : 'uyari';
        if (bitti !== undefined) { siradaYaz(true); void bitti({ ileti, ton, surer: bekler > 0 }).finally(() => { siradaYaz(false); tek.birak(); }); return; }
        tek.birak();
        void istemci.invalidateQueries({ queryKey: GIRIS_ANAHTARI });
        bildir(ton, `${ileti}.`);
        kapat();
      },
      onError: tek.birak,
    });
  };
  // Pencere açıkken biten muayenede yazılacak karar kalmaz.
  useEffect(() => { if (m.bitti) komut.reset(); }, [m.bitti]);
  const ozet = ihlal ?? `${[kabul > 0 && `${String(kabul)} adet ${firmada ? 'firmadan gelebilir' : 'sonraki adıma geçer'}`, red > 0 && `${String(red)} adet ${firmada ? 'için uygunsuzluk açılır, parça karantinada döner' : 'kalite kararına ayrılır'}`, kalan > 0 && `${String(kalan)} adet muayene bekler`].filter(Boolean).join(', ')}.`;
  return (
    <>
      <Pencere acik tur="yan" yaziSorusu={false} kapat={() => { if (!komut.isPending) cikis.kapat(); }} baslik={`${m.bitti ? 'Muayene kararları' : 'Muayene kararı'} · ${adimAdi(m)}`}
        alt={m.bitti ? undefined : <><p id={`${formKimligi}-ozet`} className="tc-km1-panel-alt-metin" role="status">{ozet}</p>
          <Dugme tur="birincil" type="submit" form={formKimligi} yukleniyor={komut.isPending || sirada} disabled={ihlal !== null || kilitli} aria-describedby={`${formKimligi}-ozet`}>{veSiradaki('Kararı yaz')}</Dugme></>}>
        <div className="tc-km-gkk-alanlar">
          <SonIs yazildi={yazildi} />
          <Ozet m={m} />
          {!m.bitti && (
            <>
              <Gecis metin={m.randevu?.an ? `Randevu ${randevuMetni(m.randevu.an)}` : 'Randevu yok'} eylem={m.randevu === null ? 'Randevu yaz' : 'Değiştir'} yap={gecis.kapat} />
              <form id={formKimligi} className="tc-km-gkk-alanlar" noValidate onSubmit={(e) => { e.preventDefault(); kaydet(); }}>
                {m.bekleyen > 0 && <span><Dugme simge="check" onClick={() => { gYaz((x) => ({ ...x, kabul: String(m.bekleyen), red: '', neden: '' })); }}>Tamamı kabul ({m.bekleyen})</Dugme></span>}
                <div className="tc-km-gkk-ikili">
                  <Girdi etiket="Kabul" type="number" inputMode="numeric" min={0} max={m.bekleyen} value={g.kabul} onChange={al('kabul')} />
                  <Girdi etiket="Ret" type="number" inputMode="numeric" min={0} max={m.bekleyen} value={g.red} onChange={al('red')} />
                  {red > 0 && <Secim etiket="Ret nedeni" bosSecenek="Neden seçin" secenekler={a.nedenler.map((n) => ({ deger: n.kod, baslik: n.ad }))} value={g.neden} onChange={al('neden')} />}
                </div>
                <div className="tc-km-gkk-ikili">
                  <Girdi etiket="Muayene eden kişi" maxLength={120} value={g.kisi} onChange={al('kisi')} />
                  <Girdi etiket={disaridan ? 'Kuruluş' : 'Kuruluş (isteğe bağlı)'} maxLength={120} value={g.kurulus} onChange={al('kurulus')} />
                  <Girdi etiket="Muayene tarihi" type="date" max={bugun()} value={g.tarih} onChange={al('tarih')} />
                </div>
                <CokSatir etiket="Not (isteğe bağlı)" rows={2} maxLength={300} value={g.not} onChange={al('not')} />
                <KayitHatasi ileti={komut.isError ? hataIletisi(komut.error, 'Karar yazılamadı; yeniden deneyin.') : null} />
              </form>
              <section aria-label="Belgeler">
                <h4>Belgeler</h4>
                <p className="tc-km-gkk-soluk">{m.istenen.length === 0 ? 'Rotada belge istenmemiş; eklemek isteğe bağlıdır.' : m.kararSayisi > 0 ? 'Her kararın belgesi ayrıdır; önceki kararınki onunla kalır.' : 'Belgeler yüklenmeden kabul yazılmaz; hepsi ret ise belge gerekmez.'}</p>
                <KararBelgeleri isEmriId={m.isEmriId} kararNo={a.kararNo} istenen={m.istenen} belgeler={a.belgeler} yazildi={false} />
              </section>
            </>
          )}
          {a.kararlar.length > 0 && (
            <section aria-label="Verilen kararlar">
              <h4>{m.bitti ? 'Kararlar' : 'Önceki kararlar'}</h4>
              <ul className="tc-km-gkk-kararlar">
                {a.kararlar.map((k) => (
                  <li key={k.kararNo}>
                    <div className="tc-km-mua-karar">
                      <b>{k.kabul} kabul, {k.red} ret</b>
                      {k.geriAlma === null ? <Dugme simge="rotate" aria-label={`${String(k.kararNo)}. kararı geri al`} onClick={() => { geriYaz(k); }}>Geri al</Dugme> : <Rozet ton="pasif">Geri alındı</Rozet>}
                    </div>
                    <p className="tc-km-gkk-soluk">{[trd(k.muayeneTarihi), k.muayeneEden, k.kurulus, k.yazan && `yazan ${k.yazan}`].filter(Boolean).join(', ')}{k.aciklama && `. ${k.aciklama}`}</p>
                    {k.geriAlma !== null && <p className="tc-km-gkk-soluk">Geri alma nedeni: {k.geriAlma.neden}{k.geriAlma.yazan && ` (${k.geriAlma.yazan})`}</p>}
                    {k.geriAlma === null && <details><summary>Belgeler ({k.belgeler.length})</summary><KararBelgeleri isEmriId={m.isEmriId} kararNo={k.kararNo} istenen={m.istenen} belgeler={k.belgeler} yazildi /></details>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </Pencere>
      {geri !== null && <KararGeriAl m={m} k={geri} kapat={() => { geriYaz(null); }} />}
      {cikis.soru}
      {gecis.soru}
    </>
  );
}

function KararGeriAl({ m, k, kapat }: { m: MuayeneSatiri; k: MuayeneKararSatiri; kapat: () => void }) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const komut = useMuayeneKomutu(m.isEmriId);
  return (
    <NedenPenceresi baslik="Karar geri alınsın mı?" onayMetni="Kararı geri al" hata={komut.isError ? hataIletisi(komut.error, 'Karar geri alınamadı.') : null} yukleniyor={komut.isPending} vazgec={kapat}
      aciklama={`${String(k.kabul)} kabul, ${String(k.red)} ret yeniden muayene bekler. Kayıt silinmez, geri alındığı yazılır.`}
      onayla={(neden) => {
        komut.mutate({ tur: 'geri-al', kararNo: k.kararNo, govde: { neden } }, {
          onSuccess: (c) => { void istemci.invalidateQueries({ queryKey: GIRIS_ANAHTARI }); bildir(c.uyari === null ? 'tamam' : 'uyari', `${adimAdi(m)}: karar geri alındı.${c.uyari === null ? '' : ` ${c.uyari}`}`); kapat(); },
        });
      }} />
  );
}
