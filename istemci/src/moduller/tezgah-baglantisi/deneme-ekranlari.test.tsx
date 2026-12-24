import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { HESAP_NOTU, YAZIM_NOTU } from './deneme-ortak.tsx';
import { Durus } from './Durus.tsx';
import { Esleme } from './Esleme.tsx';
import { GecisHazirligi } from './GecisHazirligi.tsx';
import { ORNEK_DURUS, ORNEK_ESLEME, ORNEK_GECIS, ORNEK_OEE, ORNEK_SAYIM } from './fikstur-deneme.ts';
import { Oee } from './Oee.tsx';
import { Sayim } from './Sayim.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const CEVAP: Record<string, () => unknown> = { esleme: ORNEK_ESLEME, sayim: ORNEK_SAYIM, durus: ORNEK_DURUS, oee: ORNEK_OEE, gecis: ORNEK_GECIS };

function sunucuKur(kip: keyof typeof YAZIM_NOTU = 'dogrudan') {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    if (adres.endsWith('/deneme/sayim-yazimi')) return json(200, { kip });
    const bolum = /\/deneme\/([a-z]+)/.exec(adres)?.[1];
    const cevap = bolum === undefined ? undefined : CEVAP[bolum];
    return cevap ? json(200, cevap()) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
}

function ac(ekran: ReactNode, kip?: keyof typeof YAZIM_NOTU) {
  sunucuKur(kip);
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider></MemoryRouter>);
}

const kacis = (m: string) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Tezgâh bağlantısı deneme ekranları (kart 3811)', () => {
  const EKRANLAR: [string, string, () => ReactNode][] = [
    ['Makine eşleme', 'ORNM002', () => <Esleme />],
    ['Sayım', 'ORN-IE-1042 · OP 20', () => <Sayim />],
    ['Duruş ve alarm', 'ORN Acil stop', () => <Durus />],
    ['OEE', 'ORN-M-001 · ORN-T01', () => <Oee />],
    ['Geçiş hazırlığı', 'ORN-M-001 · ORN-T01', () => <GecisHazirligi />],
  ];
  it.each(EKRANLAR)('%s fikstürle açılır, başlık tek kalıptadır ve kaydın nerede yazıldığı söylenir', async (baslik, ornek, ekran) => {
    ac(ekran());
    expect((await screen.findAllByText(new RegExp(kacis(ornek)))).length).toBeGreaterThan(0);
    expect(await screen.findByText(`${HESAP_NOTU} ${YAZIM_NOTU.dogrudan}`)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/hiçbir şey yazılmaz|Veri yok:/);
    expect(screen.getAllByText(baslik).length).toBeGreaterThan(0);
    expect(screen.queryByText(/\(deneme\)|denemesi/)).toBeNull();
  });

  it.each(['kapali', 'onayla', 'dogrudan'] as const)('not sayım yazımı ayarına göre değişir: %s (4969)', async (kip) => {
    ac(<Sayim />, kip);
    expect(await screen.findByText(`${HESAP_NOTU} ${YAZIM_NOTU[kip]}`)).toBeTruthy();
  });

  it('Eşleme: Kaydet değişiklik olmadan pasif, öneri olan onaysız satırda "Öneriyi onayla" etkin; değer değişince Kaydet açılır', async () => {
    ac(<Esleme />);
    await screen.findByLabelText('ORN-T01 çevrimde parça');
    const kaydetler = screen.getAllByRole('button', { name: 'Kaydet' }) as HTMLButtonElement[];
    expect(kaydetler).toHaveLength(2);
    expect(kaydetler.every((d) => d.disabled)).toBe(true);
    expect((screen.getByRole('button', { name: 'Öneriyi onayla' }) as HTMLButtonElement).disabled).toBe(false);
    const satir = screen.getByLabelText('ORN-T01 çevrimde parça').closest('tr') as HTMLElement;
    fireEvent.change(within(satir).getByLabelText('ORN-T01 çevrimde parça'), { target: { value: '2' } });
    expect((within(satir).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(within(satir).getByLabelText('ORN-T01 çevrimde parça'), { target: { value: '1' } });
    expect((within(satir).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Eşleme (4347 D3): birden çok sayaçta uyarı ve seçim; seçilen öğe kaydette gider; Heidenhain\'de seçim yok, tek sayaçta uyarı yok', async () => {
    ac(<Esleme />);
    const secim = await screen.findByLabelText('ORN-T09 sayılacak sayaç') as HTMLSelectElement;
    const satir = secim.closest('tr') as HTMLElement;
    expect(within(satir).getByText('Birden çok sayaç var, seçin')).toBeTruthy();
    expect(screen.getAllByText('Birden çok sayaç var, seçin')).toHaveLength(1);
    expect(Array.from(secim.options).map((o) => o.textContent)).toEqual(['İlk sayaç', 'orn_p1_pc · ALL · Path', 'orn_p2_pc · ALL · Path', 'orn_pc_hedef · TARGET · Path']);
    expect(screen.queryByLabelText('ORNM002 sayılacak sayaç')).toBeNull();
    expect(screen.getByText('PLC sayacı (Heidenhain ayarı)')).toBeTruthy();
    fireEvent.change(secim, { target: { value: 'orn_p2_pc' } });
    fireEvent.click(within(satir).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => {
      const kayit = vi.mocked(fetch).mock.calls.find(([adres]) => String(adres).includes('/esleme/ORN-T09/kaydet'));
      expect(JSON.parse(String((kayit?.[1] as RequestInit | undefined)?.body))).toMatchObject({ sayacOgesi: 'orn_p2_pc' });
    });
  });

  it('Eşleme (4624 bölüm 2): Alanlar penceresi; seçili öğe gelmezse uyarı, otomatiğe düşülmez; seçim kaydet ile gider; Heidenhain seçenekleri kendi öğeleri', async () => {
    const oge = (kimlik: string, tur: string, bilesen: string | null, deger: string | null) => ({ kimlik, ad: kimlik, tur, bilesen, deger });
    CEVAP['esleme'] = () => {
      const v = ORNEK_ESLEME();
      const [t01, lsv2] = v.cihazlar;
      t01!.alanlar = t01!.alanlar.map((a) => (a.alan === 'isMiliYuku' ? { ...a, otomatik: 'orn_s_yuk' }
        : a.alan === 'isMiliSicakligi' ? { ...a, secili: 'orn_eski', otomatik: 'orn_s_sic' } : a));
      t01!.ogeAdaylari = [oge('orn_s_yuk', 'Load', 'Spindle', '42'), oge('orn_c_yuk', 'Load', 'Rotary', '35'), oge('orn_s_sic', 'Temperature', 'Spindle', '38')];
      lsv2!.ogeAdaylari = [oge('orn_lsv2_takim', 'ToolNumber', null, '12')];
      return v;
    };
    try {
      ac(<Esleme />);
      await screen.findByLabelText('ORN-T01 çevrimde parça');
      const satir = screen.getByLabelText('ORN-T01 çevrimde parça').closest('tr') as HTMLElement;
      expect(within(satir).getByText('1 seçili')).toBeTruthy();
      fireEvent.click(within(satir).getByRole('button', { name: 'Alanlar' }));
      const pencere = await screen.findByRole('dialog', { name: 'ORN-T01 alanları' });
      expect(within(pencere).getByText('Şimdi: 42')).toBeTruthy();
      const sicaklik = within(pencere).getByLabelText('ORN-T01 İş mili sıcaklığı') as HTMLSelectElement;
      expect(sicaklik.value).toBe('orn_eski');
      expect(Array.from(sicaklik.options).map((o) => o.textContent)).toEqual(['Otomatik: orn_s_sic', 'orn_s_yuk · Load · Spindle', 'orn_c_yuk · Load · Rotary', 'orn_s_sic · Temperature · Spindle', 'orn_eski · artık gelmiyor']);
      // Sıcaklıkta seçili öğe gelmiyor: otomatiğin değeri (38) gösterilmez.
      expect(within(pencere).getAllByText('Tezgâh bu değeri göndermiyor')).toHaveLength(4);
      expect(within(pencere).queryByText('Şimdi: 38')).toBeNull();
      const kaydet = within(pencere).getByRole('button', { name: 'Alanları kaydet' }) as HTMLButtonElement;
      expect(kaydet.disabled).toBe(true);
      fireEvent.change(within(pencere).getByLabelText('ORN-T01 İş mili yükü'), { target: { value: 'orn_c_yuk' } });
      expect(within(pencere).getByText('Şimdi: 35')).toBeTruthy();
      fireEvent.click(kaydet);
      await vi.waitFor(() => {
        const kayit = vi.mocked(fetch).mock.calls.find(([adres]) => String(adres).includes('/esleme/ORN-T01/alanlar'));
        expect(JSON.parse(String((kayit?.[1] as RequestInit | undefined)?.body))).toEqual({
          secimler: { isMiliYuku: 'orn_c_yuk', isMiliHizi: null, isMiliSicakligi: 'orn_eski', takim: null, ilerleme: null },
        });
      });
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      const lsv2 = screen.getByText('PLC sayacı (Heidenhain ayarı)').closest('tr') as HTMLElement;
      fireEvent.click(within(lsv2).getByRole('button', { name: 'Alanlar' }));
      const p2 = await screen.findByRole('dialog', { name: 'ORNM002 alanları' });
      expect(Array.from((within(p2).getByLabelText('ORNM002 Takım') as HTMLSelectElement).options).map((o) => o.textContent)).toEqual(['Otomatik: yok', 'orn_lsv2_takim · ToolNumber']);
    } finally {
      CEVAP['esleme'] = ORNEK_ESLEME;
    }
  });

  it('Sayım (4347 D3): sayaç seçilmemiş çok sayaçlı tezgâhta bölüm başında uyarı; ötekinde yok', async () => {
    CEVAP['sayim'] = () => { const v = ORNEK_SAYIM(); v.makineler[0]!.cokluSayac = true; return v; };
    try {
      ac(<Sayim />);
      const not = await screen.findByText(/birden çok parça sayacı gönderiyor/);
      expect(not.closest('section')?.getAttribute('aria-label')).toBe('ORN-M-001 · ORN-T01');
      expect(screen.getAllByText(/birden çok parça sayacı gönderiyor/)).toHaveLength(1);
    } finally {
      CEVAP['sayim'] = ORNEK_SAYIM;
    }
  });

  it('Sayım (4347 D4): sayaç sağlığı işaretleri ilgili işin tezgâh adedi altında, açıklamasıyla; güçlü olan kırmızı, işaretsiz işte yok', async () => {
    ac(<Sayim />);
    const isinma = await screen.findByText('ısınma programı');
    const satir = (metin: string) => screen.getByText(metin).closest('tr');
    expect(isinma.closest('tr')).toBe(screen.getByText('ORN-IE-1042 · OP 20').closest('tr'));
    expect(isinma.parentElement?.className).toContain('tc-tzb-isaret');
    expect(isinma.parentElement?.className).toContain('tc-tzb-eski');
    expect(isinma.parentElement?.getAttribute('title')).toMatch(/Sayılmayan programlar/);
    const kayip = screen.getByText('sıfırlamada kayıp olası');
    expect(kayip.parentElement?.className).toContain('tc-tzb-alarm');
    expect(kayip.parentElement?.querySelector('svg')).toBeTruthy();
    expect(satir('sıfırlamada kayıp olası')).toBe(satir('büyük sıçrama'));
    expect(satir('sıfırlamada kayıp olası')).toBe(screen.getByText('ORN-IE-1044 · OP 30').closest('tr'));
    expect(screen.getByText('ORN-IE-1043 · OP 10').closest('tr')?.querySelector('.tc-tzb-isaret')).toBeNull();
  });

  it('Eşleme: son değişiklik zamanı uygulamadaki nokta biçimindedir', async () => {
    ac(<Esleme />);
    await screen.findByLabelText('ORN-T01 çevrimde parça');
    expect(screen.getByText(/^\d{2}\.\d{2} \d{2}:\d{2} · ORN Yönetici$/)).toBeTruthy();
    expect(screen.queryByText(/\d{2}\/\d{2} \d{2}:\d{2}/)).toBeNull();
  });

  it('OEE: 5 puandan fazla fark "≠" ile ve erişilebilir adla işaretlenir; eşlenmemiş makinede veri yok notu tek kez yazılır', async () => {
    ac(<Oee />);
    await screen.findByText('ORN-M-001 · ORN-T01');
    // Fikstürde kullanılabilirlik ve performans 5 puandan fazla ayrışır, OEE ve kalite ayrışmaz.
    expect(screen.getAllByLabelText('OEE modülünden 5 puandan fazla farklı')).toHaveLength(2);
    expect(screen.queryAllByText(/OEE modülü veri yok/)).toHaveLength(0);
    expect(screen.getAllByText(/OEE modülü verisi yok/)).toHaveLength(1);
  });

  it('Geçiş: değeri olmayan ölçüt "değer yok" yazar', async () => {
    ac(<GecisHazirligi />);
    await screen.findAllByText(/öneri ORN-M-002, onay bekliyor/);
    expect(screen.getAllByText(/Eksik · değer yok/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Eksik · —/)).toBeNull();
  });

  it('Duruş: dosya adı ve kod görünmez; zaman çizgisi özetli, saat eksenli ve parça başına başlıklıdır', async () => {
    ac(<Durus />);
    const cizgi = await screen.findByRole('img', { name: /^ORN-T01 zaman çizgisi, .+ toplam duruş 53 dk$/ });
    expect(screen.getByText(/terminal karşılaştırması yok/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/BASKA-MODUL|\.md|\(M1\)/);
    expect(cizgi.querySelectorAll('rect > title')).toHaveLength(9);
    expect(cizgi.querySelector('rect > title')?.textContent).toMatch(/^Vardiya dışı: \d{2}\.\d{2} \d{2}:\d{2} – \d{2}\.\d{2} \d{2}:\d{2}$/);
    const eksen = (cizgi.parentElement as HTMLElement).querySelector('ol') as HTMLElement;
    // Tesis saatiyle yazılır (sınama makinesinin dilimine bağlı değil): bir günlük pencerede 6 saatlik 5 işaret, ilk ve son aynı saat.
    const saatler = Array.from(eksen.querySelectorAll('li')).map((l) => l.textContent ?? '');
    expect(saatler).toHaveLength(5);
    expect(saatler.every((z) => /^\d{2}:00$/.test(z))).toBe(true);
    expect(saatler[0]).toBe(saatler[4]);
    expect((Number(saatler[1]!.slice(0, 2)) - Number(saatler[0]!.slice(0, 2)) + 24) % 24).toBe(6);
  });

  it('Sayım: sayaç sıfırlandı notu sayının altında tek satırdadır, kod ve süre kırılmaz', async () => {
    ac(<Sayim />);
    const not = await screen.findByText('sayaç sıfırlandı');
    expect(not.parentElement?.className).toContain('tc-tzb-not-satir');
    expect(not.parentElement?.querySelector('svg')).toBeTruthy();
    expect((screen.getByText('ORN-IE-1042 · OP 20') as HTMLElement).className).toContain('tc-tzb-kirilmaz');
  });

  it('3814 a Sayım: çevrimde parçanın kaynağı görünür yazılır; emir adımı 1 iken tezgâh ayarı büyükse yalnız o satır işaretlenir', async () => {
    const asil = CEVAP['sayim']!;
    CEVAP['sayim'] = () => {
      const c = ORNEK_SAYIM();
      c.makineler[0]!.cevrimdeParca = 4;
      return c;
    };
    try {
      ac(<Sayim />);
      await screen.findByText('ORN-IE-1042 · OP 20');
      expect(screen.getAllByText('emir adımı')).toHaveLength(2);
      expect(screen.getByText('tezgâh ayarı (adım yok)')).toBeTruthy();
      const uyari = screen.getAllByText('tezgâhta 4');
      expect(uyari).toHaveLength(1);
      expect(uyari[0]!.parentElement?.querySelector('svg')).toBeTruthy();
      expect(within(uyari[0]!.closest('tr')!).getByText('ORN-IE-1043 · OP 10')).toBeTruthy();
    } finally {
      CEVAP['sayim'] = asil;
    }
  });

  it('Sayım: program eşleşmesi dört durumda ayrı rozet metni taşır, Deneme/ayar sütunu ve Program değişti notu görünür', async () => {
    ac(<Sayim />);
    await screen.findByText('ORN-IE-1042 · OP 20');
    expect(screen.getByText('Uyuşuyor (NC kaydı)')).toBeTruthy();
    expect(screen.getByText('Uyuşuyor (tahmin)')).toBeTruthy();
    expect(screen.getByText('Uyuşmuyor')).toBeTruthy();
    expect(screen.getAllByRole('columnheader', { name: 'Deneme/ayar' }).length).toBeGreaterThan(0);
    const degisti = screen.getAllByText('Program değişti');
    expect(degisti).toHaveLength(1);
    expect(degisti[0]!.parentElement?.querySelector('svg')).toBeTruthy();
    expect(screen.getByText(/Dryrun ve Singleblock kapalı/)).toBeTruthy();
    expect(screen.getByText(/Proses'te NC programı kayıtlıysa o adlarla yapılır/)).toBeTruthy();
  });

  it('Sayım: program kullanımı bağlı işleri virgülle yazar, işe bağlanmayan programlar ayrı listededir; boş makinede bölüm yok', async () => {
    ac(<Sayim />);
    await screen.findByText('ORN-IE-1042 · OP 20');
    expect(screen.getByRole('heading', { name: 'Program kullanımı' })).toBeTruthy();
    expect(screen.getByText('ORN-IE-1043, ORN-IE-1045')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Hiçbir işe bağlanmayan programlar' })).toBeTruthy();
    const bagsiz = screen.getByRole('table', { name: 'ORN-T01 işe bağlanmayan programlar' });
    expect(within(bagsiz).getByText('O1204')).toBeTruthy();
    expect(within(bagsiz).queryByText('ORN-P-100-OP20.NC')).toBeNull();
    expect(screen.getAllByRole('heading', { name: 'Program kullanımı' })).toHaveLength(1);
  });

  it('Geçiş: iş eşleşmesi ve uyuşmazlık ölçütleri eşiklerle yazılır; ölçülemeyen ölçüt nedenini söyler', async () => {
    ac(<GecisHazirligi />);
    expect((await screen.findAllByText('Üretim artışlarının %95’inden fazlası bir iş emrine bağlı')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('“Uyuşmuyor” oranı %2’nin altında').length).toBeGreaterThan(0);
    expect(screen.getByText(/Eksik · %33,3 · 3 iş · “Uyuşmuyor” oranı eşiğin üstünde/)).toBeTruthy();
  });
});

describe('Tezgâh deneme ölçütleri (kart 4128)', () => {
  it('Sayım: Proses NC kaydı olan işte kayıtlı adlar yazılır; kaydı olmayan işte satır çıkmaz', async () => {
    ac(<Sayim />);
    await screen.findByText('ORN-IE-1042 · OP 20');
    const ncler = screen.getAllByText('Proses NC:');
    expect(ncler).toHaveLength(2);
    expect(screen.getByText('ORN-P-330-OP30.NC')).toBeTruthy();
  });

  it('Sayım: birden çok Proses NC adı ayrı ögelerde sarar; satır sarmayan (nowrap) not satırı değildir', async () => {
    const asil = CEVAP['sayim']!;
    const ADLAR = ['ORN-P-100-OP20-KABA-ISLEME.NC', 'ORN-P-100-OP20-INCE-ISLEME.NC', 'ORN-P-100-OP20-DELIK.NC'];
    CEVAP['sayim'] = () => {
      const v = ORNEK_SAYIM();
      v.makineler[0]!.isler[0] = { ...v.makineler[0]!.isler[0]!, ncProgramlari: ADLAR };
      return v;
    };
    try {
      ac(<Sayim />);
      await screen.findByText('ORN-IE-1042 · OP 20');
      for (const ad of ADLAR) expect(screen.getAllByText(ad).every((e) => e.classList.contains('tc-tzb-nc-ad'))).toBe(true);
      const satir = screen.getAllByText('Proses NC:')[0]!.parentElement!;
      expect(satir.classList.contains('tc-tzb-nc')).toBe(true);
      expect(satir.classList.contains('tc-tzb-not-satir')).toBe(false);
    } finally {
      CEVAP['sayim'] = asil;
    }
  });

  it('Geçiş: kumandanın vermediği alarm "Ölçülemez" yazar, eksik sayılmaz; kaynak seçimi kaydedilir', async () => {
    const govdeler: unknown[] = [];
    sunucuKur();
    const asil = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (adres, init) => {
      if (String(adres).endsWith('/alarm-kaynagi')) { govdeler.push(JSON.parse(String(init?.body))); return json(200, ORNEK_ESLEME()); }
      return asil(adres, init);
    });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici><GecisHazirligi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
    const kart = await screen.findByRole('region', { name: /ORNM002/ });
    expect(within(kart).getByText(/^Ölçülemez · değer yok · Alarm: kumanda desteklemiyor/)).toBeTruthy();
    // Ölçülemeyen ölçüt eksik sayısına girmez: 8 ölçütten 1 tamam, 1 ölçülemez, 6 eksik.
    expect(within(kart).getByText('6 eksik')).toBeTruthy();
    expect(within(kart).getByText('Alarm kaynağı seçilmeli')).toBeTruthy();
    const secim = within(kart).getByRole('combobox', { name: 'ORNM002 alarm kaynağı' });
    expect(within(screen.getByRole('region', { name: /ORN-T01/ })).queryByRole('combobox')).toBeNull();
    fireEvent.change(secim, { target: { value: 'smartes' } });
    await vi.waitFor(() => { expect(govdeler).toEqual([{ alarmKaynagi: 'smartes' }]); });
  });

  it('4400 Geçiş: düğme yalnız hazır, eşli ve SmartES olmayan makinede; onayla açılır, açık geçişte "Terminale dön" kapatır', async () => {
    const yollar: string[] = [];
    const asilCevap = CEVAP['gecis']!;
    let acik = false;
    CEVAP['gecis'] = () => {
      const v = ORNEK_GECIS();
      v.makineler[0] = { ...v.makineler[0]!, hazir: true, oeeGecisi: acik ? { baslangic: '2099-10-05T09:00:00.000Z', acan: 'ORN Yönetici' } : null };
      v.makineler[1] = { ...v.makineler[1]!, hazir: true };
      return v;
    };
    try {
      sunucuKur();
      const asil = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation(async (adres, init) => {
        const a = String(adres);
        if (/\/oee-(ac|kapat)$/.test(a)) { yollar.push(a.replace(/^.*\/deneme\//, '')); acik = a.endsWith('/oee-ac'); return json(200, CEVAP['gecis']!()); }
        return asil(adres, init);
      });
      const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const gecersiz = vi.spyOn(istemci, 'invalidateQueries');
      render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici><GecisHazirligi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
      const kart = await screen.findByRole('region', { name: /ORN-T01/ });
      expect(within(screen.getByRole('region', { name: /ORNM002/ })).queryByRole('button', { name: /tezgâhtan al/ })).toBeNull();
      fireEvent.click(within(kart).getByRole('button', { name: "OEE'yi tezgâhtan al" }));
      const pencere = await screen.findByRole('dialog', { name: /OEE tezgâhtan alınsın mı/ });
      expect(within(pencere).getByText(/Geçmiş dönemler değişmez/)).toBeTruthy();
      fireEvent.click(within(pencere).getByRole('button', { name: 'Tezgâhtan al' }));
      await vi.waitFor(() => { expect(yollar).toEqual(['gecis/ORN-T01/oee-ac']); });
      expect(await within(kart).findByText('OEE tezgâhtan')).toBeTruthy();
      await vi.waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      expect(gecersiz).toHaveBeenCalledWith({ queryKey: ['oee'] });
      expect(gecersiz).toHaveBeenCalledWith({ queryKey: ['tezgah-baglantisi', 'deneme'] });
      expect(within(kart).getByText(/ORN Yönetici/)).toBeTruthy();
      fireEvent.click(within(kart).getByRole('button', { name: 'Terminale dön' }));
      fireEvent.click(within(await screen.findByRole('dialog', { name: /OEE terminale dönsün mü/ })).getByRole('button', { name: 'Terminale dön' }));
      await vi.waitFor(() => { expect(yollar).toEqual(['gecis/ORN-T01/oee-ac', 'gecis/ORN-T01/oee-kapat']); });
      expect(await within(kart).findByRole('button', { name: "OEE'yi tezgâhtan al" })).toBeTruthy();
    } finally {
      CEVAP['gecis'] = asilCevap;
    }
  });

  it('4400 Geçiş: sunucu reddederse hata bildirilir, pencere kapanır, düğme yerinde kalır, sorgular yenilenmez', async () => {
    const asilCevap = CEVAP['gecis']!;
    CEVAP['gecis'] = () => {
      const v = ORNEK_GECIS();
      v.makineler[0] = { ...v.makineler[0]!, hazir: true };
      return v;
    };
    try {
      sunucuKur();
      const asil = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation(async (adres, init) => (/\/oee-ac$/.test(String(adres))
        ? json(409, { kod: 'CAKISMA', mesaj: 'Geçiş ölçütleri tamam değil; OEE tezgâhtan alınamaz.' } satisfies HataGovdesi)
        : asil(adres, init)));
      const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const gecersiz = vi.spyOn(istemci, 'invalidateQueries');
      render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici><GecisHazirligi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
      const kart = await screen.findByRole('region', { name: /ORN-T01/ });
      fireEvent.click(within(kart).getByRole('button', { name: "OEE'yi tezgâhtan al" }));
      fireEvent.click(within(await screen.findByRole('dialog', { name: /OEE tezgâhtan alınsın mı/ })).getByRole('button', { name: 'Tezgâhtan al' }));
      expect(await screen.findByText(/Geçiş ölçütleri tamam değil/)).toBeTruthy();
      await vi.waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      expect(within(kart).getByRole('button', { name: "OEE'yi tezgâhtan al" })).toBeTruthy();
      expect(within(kart).queryByText('OEE tezgâhtan')).toBeNull();
      expect(gecersiz).not.toHaveBeenCalled();
    } finally {
      CEVAP['gecis'] = asilCevap;
    }
  });

  it('4400 Geçiş: hazır olmayan ya da SmartES makinesinde düğme yok', async () => {
    const asilCevap = CEVAP['gecis']!;
    CEVAP['gecis'] = () => {
      const v = ORNEK_GECIS();
      v.makineler[0] = { ...v.makineler[0]!, hazir: true, smartes: true };
      v.makineler[1] = { ...v.makineler[1]!, makine: { id: 2, kod: 'ORN-M-002', ad: 'ORN tezgâh' }, hazir: false };
      return v;
    };
    try {
      ac(<GecisHazirligi />);
      await screen.findByRole('region', { name: /ORN-T01/ });
      await screen.findByRole('region', { name: /ORN-M-002/ });
      expect(screen.queryByRole('button', { name: /tezgâhtan al/ })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Terminale dön' })).toBeNull();
    } finally {
      CEVAP['gecis'] = asilCevap;
    }
  });

  it('OEE: örneği az makinede gerçek çevrim "örnek az" yazar; standart şüpheliyse performans ve OEE işaretlenir', async () => {
    const asil = CEVAP['oee']!;
    CEVAP['oee'] = () => {
      const v = ORNEK_OEE();
      v.makineler[0] = { ...v.makineler[0]!, standartSupheli: true };
      return v;
    };
    try {
      ac(<Oee />);
      await screen.findByText('ORN-M-001 · ORN-T01');
      expect(screen.getAllByText(/^örnek az \//)).toHaveLength(1);
      expect(screen.getAllByText('Standart şüpheli')).toHaveLength(2);
    } finally {
      CEVAP['oee'] = asil;
    }
  });

  it('OEE: standart şüpheli değilse işaret yoktur', async () => {
    ac(<Oee />);
    await screen.findByText('ORN-M-001 · ORN-T01');
    expect(screen.queryByText('Standart şüpheli')).toBeNull();
  });
});
