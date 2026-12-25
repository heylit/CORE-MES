import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AtikBirimi, Kontrol, KontrolCevabi, KontrolEkleGovdesi, KontrolKayitlariCevabi, KontrolSonucu, KontrolTuru, SiklikBirimi,
} from '#paylasilan/sozlesme/idari-isler.ts';
import { CokSatir, Dugme, Girdi, Pencere, Rozet, Secim, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FirmaSecimi, type SecilenFirma } from './FirmaSecimi.tsx';
import {
  ATIK_BIRIMLERI, KONTROL_BEKLEYENI, KONTROL_GRUBU, KONTROL_SONUCU, KONTROL_SONUCLARI, KONTROL_TURLERI, KONTROL_TURU, SIKLIK_BIRIMI, SINIR, bugunTarihi, kalanMetni, siklikMetni, tarihMetni, uygunsuzMu,
} from './gorunum.ts';
import { RaporGirdisi, RaporPenceresi, raporAdresi, raporIletisi, raporReddi, raporYukle, type RaporsuzKayit } from './KontrolRaporu.tsx';
import { useIslemVar, useKontrolKomutu, useKorumaliGonderim, yazmaIletisi } from './yazma.ts';

const SIKLIKLAR = (Object.keys(SIKLIK_BIRIMI) as SiklikBirimi[]).map((b) => ({ deger: b, baslik: SIKLIK_BIRIMI[b] }));

// "Yapıldı", "Teslim edildi" ve "Yenile": kayıt girilir, sonraki tarih boşsa sıklıktan hesaplanır (sözleşmede yeni bitiş girilir).
// Yasal kontrolde sonuç ve belge no zorunludur (IDR-36).
function YapildiPenceresi({ kontrol, kapat }: { kontrol: Kontrol | null; kapat: () => void }) {
  const komut = useKontrolKomutu();
  const { bildir } = useBildirim();
  const [yapilma, yapilmaYaz] = useState(bugunTarihi());
  const [sonraki, sonrakiYaz] = useState('');
  const [belgeNo, belgeNoYaz] = useState('');
  const [not, notYaz] = useState('');
  const [miktar, miktarYaz] = useState('');
  const [birim, birimYaz] = useState<AtikBirimi | ''>('kg');
  const [sonuc, sonucYaz] = useState<KontrolSonucu | null>(null);
  const [rapor, raporYaz] = useState<File | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const [bekliyor, bekliyorYaz] = useState(false);
  useEffect(() => { yapilmaYaz(bugunTarihi()); sonrakiYaz(''); belgeNoYaz(''); notYaz(''); miktarYaz(''); sonucYaz(null); raporYaz(null); hataYaz(null); }, [kontrol?.id]);
  if (kontrol === null) return null;
  const atik = kontrol.tur === 'atik';
  const siklikli = kontrol.siklikDeger !== null;
  const yasal = kontrol.tur === 'yasal';
  const uygunsuz = yasal && sonuc === 'uygun-degil';
  const eksik = yapilma === '' || (!siklikli && !uygunsuz && sonraki === '')
    || (yasal && (sonuc === null || belgeNo.trim() === '' || raporReddi(rapor) !== null)) || (atik && (miktar.trim() === '' || birim === ''));

  const gonder = async () => {
    bekliyorYaz(true);
    hataYaz(null);
    try {
      const { kontrol: yeni, gecmise } = await komut(kontrol, 'yapildi', {
        yapilma,
        ...(yasal ? { sonuc, rapor: rapor === null ? null : await raporYukle(rapor) } : {}),
        ...(sonraki === '' || uygunsuz ? {} : { sonrakiTarih: sonraki }),
        ...(belgeNo.trim() === '' ? {} : { belgeNo: belgeNo.trim() }),
        ...(not.trim() === '' ? {} : { not: not.trim() }),
        ...(atik ? { miktar: miktar.trim().replace(',', '.'), birim } : {}),
      });
      bildir('tamam', `${kontrol.ad} kaydedildi; ${gecmise ? 'daha yeni kontrolü var, durum ve sonraki tarih değişmedi' : yeni.bekleyen === null ? 'sonraki tarih güncellendi' : KONTROL_BEKLEYENI[yeni.bekleyen.neden].kayitIletisi}.`);
      kapat();
    } catch (h) {
      hataYaz(raporIletisi(h, 'Kaydedilemedi'));
    } finally {
      bekliyorYaz(false);
    }
  };

  return (
    <Pencere acik kapat={kapat} baslik={`${KONTROL_TURU[kontrol.tur].eylem}: ${kontrol.ad}`}
      alt={(
        <span className="tc-ii-dugmeler">
          {hata !== null && <p className="tc-ii-hata tc-ii-alt-hata" role="alert">{hata}</p>}
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={eksik} yukleniyor={bekliyor} onClick={() => void gonder()}>Kaydet</Dugme>
        </span>
      )}
    >
      <div className="tc-ii-yigin">
        <p className="tc-ii-soluk">Şimdiki tarih {tarihMetni(kontrol.sonrakiTarih)} · {siklikMetni(kontrol)}</p>
        <Girdi etiket={atik ? 'Teslim tarihi' : 'Yapılma tarihi'} type="date" required max={bugunTarihi()} value={yapilma} onChange={(o) => yapilmaYaz(o.target.value)} />
        {atik && (
          <div className="tc-ii-iki">
            <Girdi etiket="Miktar" inputMode="decimal" required value={miktar} onChange={(o) => miktarYaz(o.target.value)} />
            <Secim etiket="Birim" required value={birim} onChange={(o) => birimYaz(o.target.value as AtikBirimi)}
              secenekler={ATIK_BIRIMLERI.map((b) => ({ deger: b, baslik: b }))} />
          </div>
        )}
        {yasal && <p className="tc-ii-ara-baslik" id="tc-ii-sonuc">Sonuç <span className="tc-ii-zorunlu" aria-hidden="true">*</span></p>}
        {yasal && (
          <div className="tc-ii-secimler" role="radiogroup" aria-labelledby="tc-ii-sonuc" aria-required="true">
            {KONTROL_SONUCLARI.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={sonuc === s} className="tc-ii-secim" {...(s === 'uygun-degil' ? { 'data-acil': true } : {})}
                onClick={() => sonucYaz(s)}><Simge ad={KONTROL_SONUCU[s].simge} />{KONTROL_SONUCU[s].etiket}</button>
            ))}
          </div>
        )}
        {uygunsuz && <p className="tc-ii-soluk" role="status">Sonraki tarih ilerlemez. Kalem, uygun ve raporlu yeni kontrole kadar Bugün'de kalır.</p>}
        <Girdi etiket={atik ? 'Form no' : 'Rapor ya da belge no'} required={yasal} maxLength={SINIR.belgeNo} value={belgeNo} onChange={(o) => belgeNoYaz(o.target.value)} />
        {yasal && <RaporGirdisi rapor={rapor} sec={raporYaz} ipucu={uygunsuz ? 'PDF ya da resim, en çok 20 MB.' : 'PDF ya da resim, en çok 20 MB. Rapor eklenene kadar sonraki tarih ilerlemez.'} />}
        {!uygunsuz && <Girdi
          etiket={siklikli ? 'Sonraki tarih (boşsa sıklıktan)' : kontrol.tur === 'sozlesme' ? 'Yeni bitiş tarihi' : 'Sonraki tarih'}
          type="date" required={!siklikli} value={sonraki} onChange={(o) => sonrakiYaz(o.target.value)}
        />}
        <CokSatir etiket="Not (isteğe bağlı)" maxLength={SINIR.not} value={not} onChange={(o) => notYaz(o.target.value)} />
      </div>
    </Pencere>
  );
}

// Kalemin eylemi: rapor bekleyende rapor, ötekilerde kayıt penceresi. Yanlış kayıt, yeni kontrol kaydıyla düzeltilir.
export function KontrolEylemi({ kontrol, kapat }: { kontrol: Kontrol | null; kapat: () => void }) {
  const [yeni, yeniYaz] = useState(false);
  useEffect(() => { yeniYaz(false); }, [kontrol?.id]);
  if (kontrol?.bekleyen?.neden === 'rapor' && !yeni) {
    return <RaporPenceresi kontrol={kontrol} kayit={{ ...kontrol.bekleyen, tamamlar: true }} kapat={kapat} yeniKayit={() => yeniYaz(true)} />;
  }
  return <YapildiPenceresi kontrol={kontrol} kapat={() => { yeniYaz(false); kapat(); }} />;
}

// Kalem ekleme ve düzenleme. Tür yalnız eklerken seçilir.
export function KontrolFormu({ acik, kontrol, kapat }: { acik: boolean; kontrol: Kontrol | null; kapat: () => void }) {
  const istemci = useQueryClient();
  const gonderim = useKorumaliGonderim();
  const komut = useKontrolKomutu();
  const { bildir } = useBildirim();
  const [tur, turYaz] = useState<KontrolTuru>('yasal');
  const [ad, adYaz] = useState('');
  const [siklikDeger, siklikDegerYaz] = useState('');
  const [siklikBirim, siklikBirimYaz] = useState<SiklikBirimi | ''>('');
  const [sonraki, sonrakiYaz] = useState('');
  const [firma, firmaYaz] = useState<SecilenFirma | null>(null);
  const [aciklama, aciklamaYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const [bekliyor, bekliyorYaz] = useState(false);
  useEffect(() => {
    if (!acik) return;
    turYaz(kontrol?.tur ?? 'yasal');
    adYaz(kontrol?.ad ?? '');
    siklikDegerYaz(kontrol?.siklikDeger === null || kontrol === null ? '' : String(kontrol.siklikDeger));
    siklikBirimYaz(kontrol?.siklikBirim ?? '');
    sonrakiYaz(kontrol?.sonrakiTarih ?? '');
    firmaYaz(kontrol?.firmaId != null ? { id: kontrol.firmaId, ad: kontrol.firmaAd ?? `Firma ${kontrol.firmaId}` } : null);
    aciklamaYaz(kontrol?.aciklama ?? '');
    hataYaz(null);
  }, [acik, kontrol?.id]);
  if (!acik) return null;
  const siklikEksik = (siklikDeger === '') !== (siklikBirim === '');
  const eksik = ad.trim() === '' || sonraki === '' || siklikEksik;

  const gonder = async () => {
    bekliyorYaz(true);
    hataYaz(null);
    const ortak = {
      ad: ad.trim(), sonrakiTarih: sonraki, firmaId: firma?.id ?? null, aciklama: aciklama.trim() === '' ? null : aciklama.trim(),
      siklikDeger: siklikDeger === '' ? null : Number(siklikDeger), siklikBirim: siklikBirim === '' ? null : siklikBirim,
    };
    try {
      if (kontrol === null) {
        const govde: KontrolEkleGovdesi = { tur, ...ortak };
        await gonderim<KontrolCevabi>('/idari-isler/kontroller/ekle', govde);
        void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
        bildir('tamam', `${ortak.ad} eklendi`);
      } else {
        await komut(kontrol, 'guncelle', ortak);
        bildir('tamam', `${ortak.ad} güncellendi`);
      }
      kapat();
    } catch (h) {
      hataYaz(yazmaIletisi(h, 'Kaydedilemedi'));
    } finally {
      bekliyorYaz(false);
    }
  };

  return (
    <Pencere acik kapat={kapat} baslik={kontrol === null ? 'Kalem ekle' : 'Kalemi düzenle'} tur="yan"
      alt={(
        <span className="tc-ii-dugmeler">
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={eksik} yukleniyor={bekliyor} onClick={() => void gonder()}>Kaydet</Dugme>
        </span>
      )}
    >
      <div className="tc-ii-yigin">
        {kontrol === null && (
          <div className="tc-ii-secimler" role="radiogroup" aria-label="Tür">
            {KONTROL_TURLERI.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={tur === t} className="tc-ii-secim" onClick={() => turYaz(t)}>
                {KONTROL_TURU[t].etiket}
              </button>
            ))}
          </div>
        )}
        <Girdi etiket="Ad" required maxLength={SINIR.ad} placeholder="Örnek: Yangın tüpleri (24 adet)" value={ad} onChange={(o) => adYaz(o.target.value)} />
        <div className="tc-ii-iki">
          <Girdi etiket="Sıklık" type="number" min={1} max={120} value={siklikDeger} onChange={(o) => siklikDegerYaz(o.target.value)} />
          <Secim etiket="Birim" bosSecenek="Sıklık yok" value={siklikBirim} secenekler={SIKLIKLAR} onChange={(o) => siklikBirimYaz(o.target.value as SiklikBirimi | '')} />
        </div>
        {siklikEksik && <p className="tc-ii-soluk">Sıklık sayı ve birimle birlikte girilir.</p>}
        <Girdi etiket={tur === 'sozlesme' ? 'Bitiş tarihi' : 'Sonraki tarih'} type="date" required value={sonraki} onChange={(o) => sonrakiYaz(o.target.value)} />
        <FirmaSecimi deger={firma} degistir={firmaYaz} />
        <CokSatir etiket="Açıklama (isteğe bağlı)" maxLength={SINIR.not} value={aciklama} onChange={(o) => aciklamaYaz(o.target.value)} />
        {hata !== null && <p className="tc-ii-hata" role="alert">{hata}</p>}
      </div>
    </Pencere>
  );
}

// Kalem ayrıntısı: geçmiş kayıtlar; düzenle ve bitir yalnız kontrol-yaz işlemi olana.
export function KontrolAyrinti({ kontrol, kapat, duzenle }: { kontrol: Kontrol | null; kapat: () => void; duzenle: (k: Kontrol) => void }) {
  const yazar = useIslemVar('idari-isler.kontrol-yaz');
  const komut = useKontrolKomutu();
  const { bildir } = useBildirim();
  const [bitirKip, bitirKipYaz] = useState(false);
  const [raporsuz, raporsuzYaz] = useState<RaporsuzKayit | null>(null);
  const [neden, nedenYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const kayitlar = useQuery({
    queryKey: anahtarlar.kayitlar(kontrol?.id ?? 0),
    queryFn: () => api.get<KontrolKayitlariCevabi>(`/idari-isler/kontroller/${kontrol?.id ?? 0}/kayitlar`),
    enabled: kontrol !== null,
  });
  useEffect(() => { bitirKipYaz(false); raporsuzYaz(null); nedenYaz(''); hataYaz(null); }, [kontrol?.id]);
  if (kontrol === null) return null;
  if (raporsuz !== null) return <RaporPenceresi kontrol={kontrol} kayit={raporsuz} kapat={kapat} />;
  const yasal = kontrol.tur === 'yasal';

  const bitir = async () => {
    try {
      await komut(kontrol, 'bitir', neden.trim() === '' ? {} : { neden: neden.trim() });
      bildir('tamam', `${kontrol.ad} bitirildi`);
      kapat();
    } catch (h) {
      hataYaz(yazmaIletisi(h, 'Bitirilemedi'));
    }
  };

  const alt = !yazar || !kontrol.aktif ? undefined : bitirKip ? (
    <span className="tc-ii-dugmeler">
      <Dugme onClick={() => bitirKipYaz(false)}>Vazgeç</Dugme>
      <Dugme tur="tehlike" simge="x" onClick={() => void bitir()}>Bitir</Dugme>
    </span>
  ) : (
    <span className="tc-ii-dugmeler">
      <Dugme simge="edit" onClick={() => duzenle(kontrol)}>Düzenle</Dugme>
      <Dugme tur="tehlike" simge="x" onClick={() => bitirKipYaz(true)}>Bitir</Dugme>
    </span>
  );

  return (
    <Pencere acik kapat={kapat} baslik={kontrol.ad} tur="yan" {...(alt ? { alt } : {})}>
      <div className="tc-ii-yigin">
        <span className="tc-ii-satir">
          {kontrol.aktif
            ? (!uygunsuzMu(kontrol) || kontrol.grup === 'gecti') && <Rozet ton={KONTROL_GRUBU[kontrol.grup].ton}>{KONTROL_GRUBU[kontrol.grup].etiket}</Rozet>
            : <Rozet ton="pasif">Bitti</Rozet>}
          {kontrol.bekleyen !== null && <Rozet ton={KONTROL_BEKLEYENI[kontrol.bekleyen.neden].ton}>{KONTROL_BEKLEYENI[kontrol.bekleyen.neden].etiket}</Rozet>}
          <span className="tc-ii-soluk">{KONTROL_TURU[kontrol.tur].etiket}</span>
        </span>
        <dl className="tc-ii-ozellikler">
          <div><dt>{kontrol.tur === 'sozlesme' ? 'Bitiş' : 'Sonraki tarih'}</dt><dd>{tarihMetni(kontrol.sonrakiTarih)}{kontrol.aktif && <> · {kalanMetni(kontrol.kalanGun)}</>}</dd></div>
          <div><dt>Sıklık</dt><dd>{siklikMetni(kontrol)}</dd></div>
          <div><dt>Firma</dt><dd>{kontrol.firmaAd ?? '—'}</dd></div>
        </dl>
        {kontrol.aciklama !== null && <p className="tc-ii-not">{kontrol.aciklama}</p>}
        <h3 className="tc-ii-ara-baslik">Geçmiş kayıtlar</h3>
        {kayitlar.isPending ? <p className="tc-ii-soluk">Yükleniyor</p>
          : (kayitlar.data?.kayitlar.length ?? 0) === 0 ? <p className="tc-ii-soluk">Henüz kayıt yok.</p>
          : (
            <ul className="tc-ii-kayitlar">
              {kayitlar.data?.kayitlar.map((r) => (
                <li key={r.id}>
                  <strong>{tarihMetni(r.yapilma)}</strong>
                  {yasal && <span> · {r.sonuc === null ? 'Sonuç girilmemiş' : KONTROL_SONUCU[r.sonuc].etiket}</span>}
                  {r.miktar !== null && <span> · {r.miktar} {r.birim}</span>}
                  {r.belgeNo !== null && <span> · <span className="mono">{r.belgeNo}</span></span>}
                  <span className="tc-ii-soluk">{r.sonrakiTarih !== null && <> · sonraki {tarihMetni(r.sonrakiTarih)}</>} · {r.kaydedenAd ?? '—'}</span>
                  {r.not !== null && <p className="tc-ii-not">{r.not}</p>}
                  {yasal && (r.raporlar.length > 0 || yazar) && (
                    <span className="tc-ii-raporlar">
                      {r.raporlar.map((d) => (
                        <a key={d.ozet} className="tc-ii-bag" href={raporAdresi(kontrol.id, r.id, d.ozet)} target="_blank" rel="noreferrer">{d.ad}</a>
                      ))}
                      {yazar && (
                        <Dugme simge="upload" aria-label={`${tarihMetni(r.yapilma)} kontrolüne rapor ekle`}
                          onClick={() => raporsuzYaz({ kayitId: r.id, belgeNo: r.belgeNo, yapilma: r.yapilma, tamamlar: kontrol.bekleyen?.kayitId === r.id && kontrol.bekleyen.neden === 'rapor' })}
                        >Rapor ekle</Dugme>
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        {bitirKip && <CokSatir etiket="Bitirme nedeni (isteğe bağlı)" maxLength={SINIR.not} value={neden} onChange={(o) => nedenYaz(o.target.value)} autoFocus />}
        {hata !== null && <p className="tc-ii-hata" role="alert">{hata}</p>}
      </div>
    </Pencere>
  );
}
