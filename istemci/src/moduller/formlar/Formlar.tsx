import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { KayitCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { KAYIT_DURUMLARI } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { DurumKutusu, Kart, Rozet, SayfaBasligi, Secim, Simge } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { FormBasligi } from './FormBasligi.tsx';
import { FormOgeleri, ImzaBlogu } from './FormOnizleme.tsx';
import { KAYIT_DURUMU, tarihMetni, zamanMetni } from './gorunum.ts';
import { useKayitlar, useSablonlar, useYayinlanmisSablon } from './veri.ts';
import './formlar.css';

// Formlar (4016): yayındaki şirket formları kategoriye göre. Şablonu Sistem Ayarları > Formlar'da yönetici tasarlar.
export function FormListesi() {
  const q = useSablonlar();
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Formlar alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Formlar yükleniyor" />;
  const kategoriler = [...new Set(q.data.sablonlar.map((s) => s.kategori))];
  return (
    <div className="tc-frm-sayfa">
      <SayfaBasligi baslik="Formlar" simge="file" alt={`${String(q.data.sablonlar.length)} yayında form`} />
      {kategoriler.length === 0 && <DurumKutusu durum="bos" mesaj="Yayında form yok. Şablonlar Sistem Ayarları > Formlar'da tasarlanır." />}
      {kategoriler.map((k) => (
        <Kart key={k} baslik={k}>
          <ul className="tc-frm-liste">
            {q.data.sablonlar.filter((s) => s.kategori === k).map((s) => (
              <li key={s.id}>
                <Link className="tc-frm-liste-bag" to={`/formlar/${String(s.id)}`}>
                  <Simge ad="file" />
                  <span className="tc-frm-liste-ad">{s.ad}</span>
                  <span className="tc-frm-soluk">{`${s.kod} · Rev ${s.revNo ?? '—'} · ${tarihMetni(s.revTarihi)}`}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Kart>
      ))}
    </div>
  );
}

export function FormSayfasi() {
  const { id } = useParams();
  const git = useNavigate();
  const q = useYayinlanmisSablon(Number(id));
  const doldurabilir = useYetki().var('formlar.doldur');
  const [hata, hataYaz] = useState<string | null>(null);
  const ac = useMutation({
    mutationFn: () => api.post<KayitCevabi>(`/formlar/sablonlar/${String(id)}/kayit-ac`, {}, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (k) => { void git(`/formlar/kayitlar/${String(k.id)}`); },
    onError: (h) => hataYaz(hataIletisi(h, 'Form açılamadı.')),
  });
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Form alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Form yükleniyor" />;
  const s = q.data;
  return (
    <div className="tc-frm-sayfa">
      <SayfaBasligi baslik={s.ad} simge="file" geri={{ etiket: 'Formlar', yap: () => { void git('/formlar'); } }} alt={s.kategori}
        {...(doldurabilir ? { birincil: { etiket: 'Formu doldur', simge: 'edit', yap: () => { hataYaz(null); ac.mutate(); }, yukleniyor: ac.isPending } } : {})}
        eylemler={[{ anahtar: 'kayitlar', baslik: 'Bu formun kayıtları', simge: 'list', sec: () => { void git(`/formlar/kayitlar?sablon=${String(s.sablonId)}`); } }]} />
      {hata !== null && <p className="tc-frm-hata" role="alert">{hata}</p>}
      <Kart>
        <div className={`tc-frm-kagit tc-frm-kagit-${s.yon}`}>
          <FormBasligi ad={s.ad} kod={s.kod} revNo={s.revNo} revTarihi={s.revTarihi} gizlilik={s.icerik.gizlilik} bolum={s.kategori} />
          <FormOgeleri ogeler={s.icerik.ogeler} />
          <ImzaBlogu />
        </div>
      </Kart>
    </div>
  );
}

const DURUM_SECENEKLERI = KAYIT_DURUMLARI.map((d) => ({ deger: d, baslik: KAYIT_DURUMU[d].ad }));

// Doldurulan formlar, en yeni önce; şablona ve duruma göre süzülür (süzgeç adreste durur, geri gelince korunur).
export function KayitListesi() {
  const [arama, aramaYaz] = useSearchParams();
  const sablonId = arama.get('sablon') === null ? null : Number(arama.get('sablon'));
  const durum = arama.get('durum');
  const sablonlar = useSablonlar();
  const q = useKayitlar(sablonId, durum);
  const suz = (anahtar: string, deger: string) => {
    const yeni = new URLSearchParams(arama);
    if (deger === '') yeni.delete(anahtar); else yeni.set(anahtar, deger);
    aramaYaz(yeni, { replace: true });
  };
  return (
    <div className="tc-frm-sayfa">
      <SayfaBasligi baslik="Form kayıtları" simge="list" alt={q.data === undefined ? undefined : `${String(q.data.kayitlar.length)}${q.data.dahaVar ? '+' : ''} kayıt`} />
      <div className="tc-frm-suzgec">
        <Secim etiket="Form" bosSecenek="Hepsi" value={sablonId === null ? '' : String(sablonId)} onChange={(e) => suz('sablon', e.target.value)}
          secenekler={(sablonlar.data?.sablonlar ?? []).map((s) => ({ deger: String(s.id), baslik: `${s.kod} · ${s.ad}` }))} />
        <Secim etiket="Durum" bosSecenek="Hepsi" value={durum ?? ''} onChange={(e) => suz('durum', e.target.value)} secenekler={DURUM_SECENEKLERI} />
      </div>
      {q.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Kayıtlar alınamadı')} yenile={() => { void q.refetch(); }} />}
      {q.data === undefined && !q.isError && <DurumKutusu durum="yukleniyor" mesaj="Kayıtlar yükleniyor" />}
      {q.data !== undefined && q.data.kayitlar.length === 0 && <DurumKutusu durum="bos" mesaj="Bu süzgeçte görebildiğiniz kayıt yok. Form, Formlar listesinden açılıp doldurulur." />}
      {q.data !== undefined && q.data.kayitlar.length > 0 && (
        <Kart>
          <ul className="tc-frm-liste">
            {q.data.kayitlar.map((k) => (
              <li key={k.id}>
                <Link className="tc-frm-liste-bag" to={`/formlar/kayitlar/${String(k.id)}`}>
                  <span className="tc-frm-liste-no">{k.no}</span>
                  <span className="tc-frm-liste-ad">{k.ad}</span>
                  <Rozet ton={KAYIT_DURUMU[k.durum].ton}>{KAYIT_DURUMU[k.durum].ad}</Rozet>
                  <span className="tc-frm-soluk">{`${k.kod} Rev ${k.revNo} · ${k.hazirlayan?.ad ?? '—'} · ${zamanMetni(k.guncelleme ?? k.olusturma)}`}</span>
                </Link>
              </li>
            ))}
          </ul>
          {q.data.dahaVar && <p className="tc-frm-soluk">Son 200 kayıt gösteriliyor; daha eskisi için forma ya da duruma göre süzün.</p>}
        </Kart>
      )}
    </div>
  );
}
