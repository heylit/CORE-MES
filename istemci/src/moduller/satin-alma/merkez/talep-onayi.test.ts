import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TalepOnayi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { PurchaseRequest, Supplier } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, backend, bump } from './store.ts';
import './ui.ts';
import { setOnaylayabilir, viewApproval, viewApprovals } from './roles.ts';
import { durumEtiketi } from './calc.ts';
import { nextStep } from './views.ts';
import { talepiOnaylayabilir, talepOnayiHali } from './talep-onayi.ts';

// 4416 a: talebin kendi onayı merkezde. Kişiler uydurmadır; zaman kimlik sırasıdır, saate bakılmaz.
const kayit = (id: number, tur: TalepOnayi['tur'], kisiId: number, notlar = '', vekaletenAdi: string | null = null): TalepOnayi => ({
  id, tur, zaman: `2026-12-01T08:0${String(id)}:00.000Z`, kisiId, kisiAdi: `Deneme ${String(kisiId)}`, notlar, vekaletenAdi,
});
const talep = (id: string, ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id, no: `T-${id}`, title: `Deneme ${id}`, department: 'Bakım', requester: '', priority: 'normal', needDate: '', notes: '', status: 'reqApproval',
  items: [{ id: 'k1', materialId: null, name: 'Deneme kalem', spec: '', qty: 10, unit: 'adet' }], rfqs: [], quotes: [], log: [], createdAt: 1,
  acanKisiId: 3, talepOnaylari: [kayit(1, 'gonder', 3)], ...ek,
});
function kur(talepler: PurchaseRequest[], ben = '7'): void {
  S.requests = Object.fromEntries(talepler.map((t) => [t.id, t]));
  S.materials = {};
  S.suppliers = { f1: { id: 'f1', name: 'Deneme Tedarikçi' } as Supplier };
  S.settings = { ...DEFAULT_SETTINGS, approvalLimits: [{ max: null, role: 'Genel müdür' }] };
  S.me = { id: ben, email: '', name: 'Deneme Onaycı' };
  bump();
}
const ciz = (html: string): HTMLElement => { const k = document.createElement('div'); k.innerHTML = html; return k; };

beforeEach(() => kur([]));
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; setOnaylayabilir(false); });

describe('4420 talep onayı: hâl ve yetki', () => {
  it('son kayıt gönder bekliyor, ret sahibinde; talep onayda değilse hâl yok', () => {
    expect(talepOnayiHali(talep('a'))).toBe('bekliyor');
    expect(talepOnayiHali(talep('a', { talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'ret', 7, 'miktar yok')] }))).toBe('reddedildi');
    expect(talepOnayiHali(talep('a', { talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'ret', 7, 'x'), kayit(3, 'gonder', 3)] }))).toBe('bekliyor');
    expect(talepOnayiHali(talep('a', { status: 'draft', talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'onay', 7)] }))).toBeNull();
  });

  it('açan onaylayamaz; reddedilmiş talep onaylanamaz; oturum yoksa onay yok', () => {
    expect(talepiOnaylayabilir(talep('a'), '7')).toBe(true);
    expect(talepiOnaylayabilir(talep('a'), '3')).toBe(false);
    expect(talepiOnaylayabilir(talep('a', { talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'ret', 7, 'x')] }), '7')).toBe(false);
    expect(talepiOnaylayabilir(talep('a'), null)).toBe(false);
  });

  it('4577: dört göz kapalıyken açan da onaylar; reddedilmiş talep yine onaylanamaz', () => {
    expect(talepiOnaylayabilir(talep('a'), '3', false)).toBe(true);
    expect(talepiOnaylayabilir(talep('a', { talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'ret', 7, 'x')] }), '3', false)).toBe(false);
  });

  it('4577: dört gözsüz onay geçmişte rozetle görünür, olağan onayda rozet yok', () => {
    const r = talep('a', { talepOnaylari: [kayit(1, 'gonder', 3), { ...kayit(2, 'onay', 3), dortGozsuz: true }] });
    expect(ciz(viewApproval(r)).querySelector('.sa-oy-gecmis')?.textContent).toContain('dört gözsüz');
    const o = talep('b', { talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'onay', 7)] });
    expect(ciz(viewApproval(o)).querySelector('.sa-oy-gecmis')?.textContent).not.toContain('dört gözsüz');
  });
});

describe('4420 talep onayı: Onaylar ekranı', () => {
  it('bekleyen talep Bekleyenler listesinde "Talep onayı" satırıdır; reddedilmiş talep listede yok', () => {
    kur([talep('a'), talep('b', { talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'ret', 7, 'x')] })]);
    const k = ciz(viewApprovals());
    expect([...k.querySelectorAll('.sa-oy-liste .no')].map((e) => e.textContent)).toEqual(['T-a']);
    expect(k.querySelector('.sa-oy-liste')?.textContent).toContain('Talep onayı');
  });

  it('onaycıya Onayla ve Reddet; açana düğme yok; reddedilmişte yalnız bilgi; geçmişte vekaleten eki', () => {
    const r = talep('a', { talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'ret', 9, 'birim yok', 'Deneme Müdür'), kayit(3, 'gonder', 3)] });
    kur([r]);
    const k = ciz(viewApproval(r));
    expect(k.querySelector('[data-act="talep-onayla"]')).not.toBeNull();
    expect(k.querySelector('[data-act="talep-reddet"]')).not.toBeNull();
    expect(k.querySelector('.sa-oy-gecmis')?.textContent).toContain('Deneme 9 (vekaleten Deneme Müdür adına), ');
    expect(k.querySelector('.sa-oy-gecmis')?.textContent).toContain('birim yok');
    kur([r], '3');
    const acan = ciz(viewApproval(r));
    expect(acan.querySelector('[data-act="talep-onayla"]')).toBeNull();
    expect(acan.textContent).toContain('Talebi siz açtınız');
    const ret = talep('b', { talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'ret', 7, 'x')] });
    kur([ret]);
    const rk = ciz(viewApproval(ret));
    expect(rk.querySelector('[data-act="talep-onayla"]')).toBeNull();
    expect(rk.textContent).toContain('talep sahibinde düzeltiliyor');
  });

  it('4577: onay ekranı ayarı izler: dört göz kapalıyken açan kendi talebinde Onayla görür, açıkken görmez', () => {
    const r = talep('a');
    kur([r], '3');
    S.settings = { ...DEFAULT_SETTINGS, approvalLimits: [{ max: null, role: 'Genel müdür' }], dortGoz: false };
    bump();
    expect(ciz(viewApproval(r)).querySelector('[data-act="talep-onayla"]')).not.toBeNull();
    S.settings = { ...DEFAULT_SETTINGS, approvalLimits: [{ max: null, role: 'Genel müdür' }], dortGoz: true };
    bump();
    expect(ciz(viewApproval(r)).querySelector('[data-act="talep-onayla"]')).toBeNull();
  });

  it('Reddet notsuz gönderilmez; notla ve Onayla uca sonuçla gider; onay işlemi yoksa hiç gitmez', () => {
    const r = talep('a');
    kur([r]);
    V.page = 'request'; V.id = r.id;
    const karar = vi.spyOn(backend, 'talepOnayiKarari').mockResolvedValue(true);
    document.body.innerHTML = `<div data-sa-merkez><div id="gres"></div><div id="toast"></div><div id="undo"></div>${viewApproval(r)}</div>`;
    setOnaylayabilir(false);
    document.querySelector<HTMLButtonElement>('[data-act="talep-onayla"]')!.click();
    expect(karar).not.toHaveBeenCalled();
    setOnaylayabilir(true);
    document.querySelector<HTMLButtonElement>('[data-act="talep-reddet"]')!.click();
    expect(karar).not.toHaveBeenCalled();
    document.querySelector<HTMLInputElement>('#tap-note')!.value = 'miktar eksik';
    document.querySelector<HTMLButtonElement>('[data-act="talep-reddet"]')!.click();
    document.querySelector<HTMLInputElement>('#tap-note')!.value = '';
    document.querySelector<HTMLButtonElement>('[data-act="talep-onayla"]')!.click();
    expect(karar.mock.calls).toEqual([['a', 'ret', 'miktar eksik'], ['a', 'onay', '']]);
  });
});

describe('4420 statü ve satın almanın ekranı', () => {
  it('etiket sunucunun statüsüdür; reddedilen talep "Reddedildi, sahibinde"; statü yoksa merkezin durumu', () => {
    expect(durumEtiketi(talep('a', { status: 'ordered', statu: 'kismi_sipariste' }))).toBe('Kısmi siparişte');
    expect(durumEtiketi(talep('a', { statu: 'onay_bekliyor' }))).toBe('Talep onayı bekliyor');
    expect(durumEtiketi(talep('a', { statu: 'onay_bekliyor', talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'ret', 7, 'x')] }))).toBe('Reddedildi, sahibinde');
    expect(durumEtiketi(talep('a', { status: 'rfq' }))).toBe('Teklif toplanıyor');
    expect(durumEtiketi(talep('a'))).toBe('Talep onayı bekliyor');
  });

  it('satın almada onaydaki talep için düğme yok: bekliyor ya da reddedildi bilgisi', () => {
    const n = nextStep(talep('a'));
    expect([n.t, n.b]).toEqual(['Talep onayı bekleniyor', []]);
    const r = nextStep(talep('a', { talepOnaylari: [kayit(1, 'gonder', 3), kayit(2, 'ret', 7, 'birim yok')] }));
    expect([r.t, r.b, r.s.includes('birim yok')]).toEqual(['Talep onayında reddedildi', [], true]);
  });
});
