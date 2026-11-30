import { Link, useNavigate, useParams } from 'react-router-dom';
import { DurumKutusu, Kart, SayfaBasligi, Simge } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { FormBasligi } from './FormBasligi.tsx';
import { FormOgeleri, ImzaBlogu } from './FormOnizleme.tsx';
import { tarihMetni } from './gorunum.ts';
import { useSablonlar, useYayinlanmisSablon } from './veri.ts';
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
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Form alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Form yükleniyor" />;
  const s = q.data;
  return (
    <div className="tc-frm-sayfa">
      <SayfaBasligi baslik={s.ad} simge="file" geri={{ etiket: 'Formlar', yap: () => { void git('/formlar'); } }} alt={s.kategori} />
      <Kart>
        <div className={`tc-frm-kagit tc-frm-kagit-${s.yon}`}>
          <FormBasligi ad={s.ad} kod={s.kod} revNo={s.revNo} revTarihi={s.revTarihi} />
          <FormOgeleri ogeler={s.icerik.ogeler} />
          <ImzaBlogu />
        </div>
      </Kart>
    </div>
  );
}
