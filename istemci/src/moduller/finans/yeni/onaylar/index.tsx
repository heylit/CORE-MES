import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useContext, useState } from 'react';
import type { OnayTalebi } from '#paylasilan/sozlesme/finans.ts';
import { CokSatir, Dugme, DurumKutusu, Kart, OnayPenceresi, Rozet, Tablo, useBildirim, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { kisaTarih, tl, YOK } from '../bicim.ts';
import { ONAY_AYARI_ANAHTARI, onayAyariOku } from '../ayarlar/onay-esikleri.tsx';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { UyariBaglami, uyariliGonder } from '../veri.ts';
import { ayniGunMetni, DURUM_ADI, DURUM_TONU, hedefAdi, iptalNedeniMetni, onayEylemleri, onaySirasi, type OnayEylemi } from './kurallar.ts';
import { ONAYLAR_ANAHTARI, onayTalepleriOku } from './veri.ts';
import './onaylar.css';

const EYLEM: Record<OnayEylemi, { etiket: string; simge: 'check' | 'x' | 'back' | 'next'; yol: string; basari: string; baslik: string; tehlikeli: boolean }> = {
  onayla: { etiket: 'Onayla', simge: 'check', yol: 'onayla', basari: 'Talep onaylandı.', baslik: 'Talebi onayla', tehlikeli: false },
  reddet: { etiket: 'Reddet', simge: 'x', yol: 'reddet', basari: 'Talep reddedildi.', baslik: 'Talebi reddet', tehlikeli: true },
  vazgec: { etiket: 'Vazgeç', simge: 'back', yol: 'vazgec', basari: 'Talepten vazgeçildi.', baslik: 'Talepten vazgeç', tehlikeli: true },
  uygula: { etiket: 'Uygula', simge: 'next', yol: 'uygula', basari: 'İşlem onay numarasıyla kaydedildi.', baslik: 'Onaylanan işlemi uygula', tehlikeli: false },
};
const EN_AZ_RED_NOTU = 3;
// Düğme adı satırı ayırt eder (aynı türde birden çok talep): firma, tutar ve tür.
const eylemKonusu = (t: OnayTalebi): string => [t.ayrinti.firma, `${tl(Number(t.tutarTl))} tutarlı`, hedefAdi(t.hedef)].filter(Boolean).join(' ');

// 3971: ikinci kişi onayı. Karar bekleyen ve uygulanmayı bekleyen talepler üstte; onaylayan (finans.onay) kendi talebi dışında
// onaylar ya da gerekçeyle reddeder; talep eden vazgeçer ve onaylanınca "Uygula" ile kayıtlı komutu çalıştırır.
export function Onaylar(_: EkranOzellikleri) {
  const izin = useYetki();
  const oturum = useOturum();
  const benimId = oturum.data?.id ?? null;
  const onaylayabilir = izin.var('finans.onay');
  const q = useQuery({ queryKey: ONAYLAR_ANAHTARI, queryFn: onayTalepleriOku });
  const ayar = useQuery({ queryKey: ONAY_AYARI_ANAHTARI, queryFn: onayAyariOku });
  const [secim, secimYaz] = useState<{ eylem: OnayEylemi; talep: OnayTalebi } | null>(null);

  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} mesaj="Onay talepleri alınamadı." yenile={() => { void q.refetch(); }} />;
  const talepler = onaySirasi(q.data.talepler);

  const sutunlar: Sutun<OnayTalebi>[] = [
    {
      anahtar: 'islem', baslik: 'İşlem',
      hucre: (t) => (
        <span className="tc-fc-yigin tc-fo-islem">
          <b>{hedefAdi(t.hedef)}</b>
          <small className="tc-fy-not">{[t.ayrinti.firma, t.ayrinti.hesap].filter(Boolean).join(' · ') || YOK}</small>
          {ayniGunMetni(t) && <small className="tc-fy-not">{ayniGunMetni(t)}</small>}
          {iptalNedeniMetni(t) && <small className="tc-fy-not">{iptalNedeniMetni(t)}</small>}
        </span>
      ),
      csv: (t) => hedefAdi(t.hedef),
    },
    { anahtar: 'tarih', baslik: 'İşlem tarihi', kirilmaz: true, hucre: (t) => (t.ayrinti.tarih ? kisaTarih(t.ayrinti.tarih) : YOK), csv: (t) => t.ayrinti.tarih ?? '' },
    {
      anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag', mono: true, kirilmaz: true,
      hucre: (t) => <span className="tc-fc-yigin"><span>{tl(Number(t.tutarTl))}</span>{t.ayrinti.tutar && !t.ayrinti.tutar.endsWith('TRY') && <small className="tc-fy-not">{t.ayrinti.tutar}</small>}</span>,
      csv: (t) => t.tutarTl,
    },
    { anahtar: 'gerekce', baslik: 'Gerekçe', hucre: (t) => t.gerekce ?? YOK },
    {
      anahtar: 'talep', baslik: 'Talep eden',
      hucre: (t) => <span className="tc-fc-yigin"><span className="tc-fo-ad">{t.talepEdenAdi ?? YOK}</span><small className="tc-fy-not">{tarihSaatMetni(t.talepZamani)}</small></span>,
      csv: (t) => t.talepEdenAdi ?? '',
    },
    {
      anahtar: 'durum', baslik: 'Durum',
      hucre: (t) => (
        <span className="tc-fc-yigin">
          <Rozet ton={DURUM_TONU[t.durum]}>{DURUM_ADI[t.durum]}</Rozet>
          {t.kararVerenAdi && <small className="tc-fy-not">{t.kararVerenAdi}{t.kararNotu ? `: ${t.kararNotu}` : ''}</small>}
        </span>
      ),
      csv: (t) => DURUM_ADI[t.durum],
    },
    {
      anahtar: 'eylem', baslik: '', csv: false,
      hucre: (t) => {
        const eylemler = onayEylemleri(t, benimId, onaylayabilir);
        if (eylemler.length === 0) return null;
        return (
          <span className="tc-fo-eylemler">
            {eylemler.map((e) => (
              <Dugme key={e} simge={EYLEM[e].simge} tur={e === 'onayla' || e === 'uygula' ? 'birincil' : 'ikincil'} onClick={() => { secimYaz({ eylem: e, talep: t }); }}
                aria-label={`${eylemKonusu(t)} talebini ${EYLEM[e].etiket.toLocaleLowerCase('tr')}`}>{EYLEM[e].etiket}</Dugme>
            ))}
          </span>
        );
      },
    },
  ];

  return (
    <div className="tc-fo">
      <p className="tc-fy-not">Eşiği aşan ödeme, iptal ve bakiye eşitlemesi ikinci kişinin onayıyla kaydedilir. Onaylanan işlemi talebi açan kişi &quot;Uygula&quot; ile kaydeder.</p>
      {ayar.data?.ayar.esikOdeme === null && <p className="tc-fy-not"><Rozet ton="uyari">Ödeme eşiği girilmedi</Rozet> Ödemeler onaysız geçer. Eşik, Ayarlar bölümünden girilir.</p>}
      <Kart baslik="Onay talepleri" simge="clipboard-check">
        <Tablo<OnayTalebi>
          etiket="Onay talepleri"
          sutunlar={sutunlar}
          satirlar={talepler}
          satirAnahtari={(t) => String(t.id)}
          bosMesaj="Onay talebi yok. Eşiği aşan bir işlem kaydedilirken “Onay iste” ile açılır."
        />
      </Kart>
      {secim && <KararPenceresi key={`${secim.eylem}:${String(secim.talep.id)}`} eylem={secim.eylem} talep={secim.talep} kapat={() => { secimYaz(null); }} />}
    </div>
  );
}

function KararPenceresi({ eylem, talep, kapat }: { eylem: OnayEylemi; talep: OnayTalebi; kapat: () => void }) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const uyariSor = useContext(UyariBaglami);
  const [not, notYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const [notHatasi, notHatasiYaz] = useState<string | null>(null);
  const [mesgul, mesgulYaz] = useState(false);
  const e = EYLEM[eylem];
  const notlu = eylem === 'onayla' || eylem === 'reddet';
  const yap = async () => {
    if (eylem === 'reddet' && not.trim().length < EN_AZ_RED_NOTU) { notHatasiYaz(`Red gerekçesi en az ${String(EN_AZ_RED_NOTU)} karakter.`); return; }
    mesgulYaz(true);
    try {
      const govde = notlu ? { surum: talep.surum, not: not.trim() === '' ? null : not.trim() } : { surum: talep.surum };
      const c = await uyariliGonder({ uc: `POST /finans/onay-talepleri/:id/${e.yol}`, parametre: { id: talep.id }, govde, tekrar: true, basari: e.basari }, uyariSor);
      if ('hata' in c) throw c.hata;
      // Uygulanan komut finans kayıtlarını değiştirir: ekranın bütün finans verisi yeniden okunur.
      void istemci.invalidateQueries({ queryKey: ['finans'] });
      bildir('tamam', e.basari);
      kapat();
    } catch (h) {
      void istemci.invalidateQueries({ queryKey: ONAYLAR_ANAHTARI });
      hataYaz(hataIletisi(h, 'İşlem yapılamadı.'));
    } finally {
      mesgulYaz(false);
    }
  };
  return (
    <OnayPenceresi acik baslik={e.baslik} onayMetni={e.etiket} tehlikeli={e.tehlikeli} yukleniyor={mesgul} onayla={() => { void yap(); }} vazgec={kapat}>
      <div className="tc-fo-iste">
        <p><b>{hedefAdi(talep.hedef)}</b> · {tl(Number(talep.tutarTl))}{talep.ayrinti.firma ? ` · ${talep.ayrinti.firma}` : ''}</p>
        {ayniGunMetni(talep) && <p>{ayniGunMetni(talep)}</p>}
        {iptalNedeniMetni(talep) && <p>{iptalNedeniMetni(talep)}</p>}
        {talep.gerekce && <p className="tc-fy-not">Gerekçe: {talep.gerekce}</p>}
        {eylem === 'uygula' && <p className="tc-fy-not">İşlem talepteki bilgilerle kaydedilir. Kayıt arada değiştiyse sunucu reddeder; o durumda yeni talep açın.</p>}
        {notlu && <CokSatir etiket={eylem === 'reddet' ? 'Red gerekçesi' : 'Not (isteğe bağlı)'} value={not} onChange={(o) => { notYaz(o.target.value); notHatasiYaz(null); hataYaz(null); }} hata={notHatasi ?? undefined} maxLength={300} />}
        {hata && <DurumKutusu durum="hata" mesaj={hata} />}
      </div>
    </OnayPenceresi>
  );
}
