import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// three yerine sayan sahte: her oluşturulan nesnenin bırakılıp bırakılmadığı izlenir.
const izler = vi.hoisted(() => ({ birakilan: [] as string[], olusan: [] as string[], baglamKaybi: 0, kesisim: [] as unknown[], isinNoktasi: [] as number[][] }));
vi.mock('./kitaplik.ts', () => {
  const vektor = (x = 0, y = 0, z = 1) => ({
    x, y, z, set(a: number, b: number, c: number) { this.x = a; this.y = b; this.z = c; }, normalize() { return this; }, multiplyScalar() { return this; },
    project() { return { x: 0, y: 0, z: 0.5 }; },
  });
  const atilir = (ad: string) => { izler.olusan.push(ad); return { dispose: () => { izler.birakilan.push(ad); } }; };
  const nesne = (ad: string, ek: object = {}) => ({ position: vektor(), rotation: vektor(), add() {}, ...ek, ...(ad ? atilir(ad) : {}) });
  class WebGLRenderer {
    domElement = document.createElement('canvas'); localClippingEnabled = false; outputEncoding = null;
    setPixelRatio() {} setSize() {} render() {} dispose() { izler.birakilan.push('cizici'); } forceContextLoss() { izler.baglamKaybi += 1; }
  }
  const T = {
    WebGLRenderer,
    Scene: function Scene() { return nesne(''); },
    PerspectiveCamera: function PerspectiveCamera() { return { ...nesne(''), up: vektor(), aspect: 1, updateProjectionMatrix() {} }; },
    OrbitControls: function OrbitControls() { return { target: vektor(), enableDamping: false, dampingFactor: 0, autoRotate: false, autoRotateSpeed: 0, enabled: true, update() {}, ...atilir('denetim') }; },
    Plane: function Plane() { return { constant: 0 }; },
    Vector3: function Vector3(x?: number, y?: number, z?: number) { return vektor(x, y, z); },
    Vector2: function Vector2(x: number, y: number) { return { x, y }; },
    Raycaster: function Raycaster() {
      return { setFromCamera(n: { x: number; y: number }) { izler.isinNoktasi.push([n.x, n.y]); }, intersectObjects: () => izler.kesisim };
    },
    MeshStandardMaterial: function MeshStandardMaterial() { return { color: { set() {} }, visible: true, ...atilir('malzeme') }; },
    LineBasicMaterial: function LineBasicMaterial() { return { color: { set() {} }, visible: true, ...atilir('cizgi-malzemesi') }; },
    Group: function Group() { return nesne(''); },
    BufferGeometry: function BufferGeometry() { return { setAttribute() {}, setIndex() {}, computeVertexNormals() {}, ...atilir('geometri') }; },
    BufferAttribute: function BufferAttribute() { return {}; },
    Mesh: function Mesh() { return nesne(''); },
    LineSegments: function LineSegments() { return nesne(''); },
    HemisphereLight: function HemisphereLight() { return nesne(''); },
    DirectionalLight: function DirectionalLight() { return nesne(''); },
    GridHelper: function GridHelper() {
      return nesne('', { geometry: atilir('izgara-geometrisi'), material: { color: { set() {} }, ...atilir('izgara-malzemesi') } });
    },
    sRGBEncoding: 1, DoubleSide: 2,
  };
  return { three: async () => T };
});
vi.mock('../veri/tema.ts', () => ({ useTema: () => ({ tema: 'dark', degistir: () => {} }) }));

class SahteGozlemci { observe() {} disconnect() {} }
vi.stubGlobal('ResizeObserver', SahteGozlemci);
// jsdom PointerEvent vermez; fireEvent koordinatı ancak fare olayı tabanıyla taşır.
if (typeof PointerEvent === 'undefined') vi.stubGlobal('PointerEvent', class extends MouseEvent {});

const { Model3B } = await import('./Model3B.tsx');

const veri = {
  bbox: { mn: [0, 0, 0], mx: [1, 1, 1] }, diag: 1.7, ep: new Float32Array(6),
  meshes: [{ p: new Float32Array(9), i: new Uint32Array(3) }, { p: new Float32Array(9), i: new Uint32Array(3) }],
} as unknown as Parameters<typeof Model3B>[0]['data'];

// Önceki testin modeli sayaçlar sıfırlanmadan kapanmalı; yoksa bıraktıkları sonraki testin sayacına düşer (sıra bağımlılığı).
afterEach(() => { cleanup(); izler.birakilan.length = 0; izler.olusan.length = 0; izler.baglamKaybi = 0; izler.kesisim = []; izler.isinNoktasi.length = 0; });

describe('Model3B kapanınca GPU belleğini bırakır (731)', () => {
  it.each([[false], [true]])('sade=%s: her geometri, malzeme ve denetim bırakılır; çizici ve bağlamı kapanır', async (sade) => {
    const g = render(<Model3B data={veri} fa={2} sade={sade} />);
    await act(async () => { await new Promise((coz) => { setTimeout(coz, 0); }); });
    expect(izler.olusan.length).toBeGreaterThan(0);
    expect(izler.birakilan).toEqual([]);
    g.unmount();
    expect([...izler.birakilan].sort()).toEqual([...izler.olusan, 'cizici'].sort());
    expect(izler.baglamKaybi).toBe(1);
    expect(izler.olusan.includes('izgara-geometrisi')).toBe(!sade);
  });
});

const kamera = { konum: [5, 5, 5] as const, hedef: [0, 0, 0] as const };
const bekle = async () => { await act(async () => { await new Promise((coz) => { setTimeout(coz, 0); }); }); };

describe('Model3B raptiye katmanı (4129-1)', () => {
  it('raptiye verilmezse araç çubuğu ve sahne eskisi gibidir', async () => {
    render(<Model3B data={veri} fa={2} />);
    await bekle();
    expect(screen.queryByRole('button', { name: 'Raptiye koy' })).toBeNull();
    expect(document.querySelector('.tc-ay5-3b-raptiyeler')).toBeNull();
  });

  it('raptiyeler numarasıyla düğme olur; dokununca seçilir; kapalı not çözüldü görünür', async () => {
    const sec = vi.fn();
    render(<Model3B data={veri} fa={2} raptiyeSec={sec} raptiyeler={[
      { id: 'a', no: 1, nokta: [0.5, 0.5, 1], normal: [0, 0, 1], kamera },
      { id: 'b', no: 2, nokta: [0.2, 0.2, 1], normal: [0, 0, 1], kamera, kapali: true },
    ]} />);
    await bekle();
    fireEvent.click(screen.getByRole('button', { name: 'Not 2' }));
    expect(sec).toHaveBeenCalledWith('b');
    expect(screen.getByRole('button', { name: 'Not 2' }).classList.contains('tc-ay5-cozuldu')).toBe(true);
    expect(screen.getByRole('button', { name: 'Not 1' }).classList.contains('tc-ay5-cozuldu')).toBe(false);
  });

  it('üç haneli not numarası daireye "99+" olarak yazılır; adı tam numarayı taşır', async () => {
    render(<Model3B data={veri} fa={2} raptiyeler={[{ id: 'c', no: 120, nokta: [0.5, 0.5, 1], normal: [0, 0, 1], kamera }]} />);
    await bekle();
    expect(screen.getByRole('button', { name: 'Not 120' }).textContent).toBe('99+');
  });

  it('raptiye kipinde sürüklemeden dokunuş yüzeyi bulur; nokta, birim normal ve kamera bildirilir', async () => {
    const koy = vi.fn();
    render(<Model3B data={veri} fa={2} raptiyeKoy={koy} />);
    await bekle();
    const sahne = screen.getByRole('img', { name: '3B model' });
    Object.defineProperty(sahne, 'clientWidth', { value: 200 }); Object.defineProperty(sahne, 'clientHeight', { value: 100 });
    izler.kesisim = [{ point: { x: 0.5, y: 0.5, z: 1 }, face: { normal: { x: 0, y: 0, z: 2 } } }];
    // Kip kapalıyken dokunuş raptiye koymaz (model döndürülür).
    fireEvent.pointerDown(sahne, { clientX: 100, clientY: 50 }); fireEvent.pointerUp(sahne, { clientX: 100, clientY: 50 });
    expect(koy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Raptiye koy' }));
    // Sürükleme raptiye koymaz.
    fireEvent.pointerDown(sahne, { clientX: 100, clientY: 50 }); fireEvent.pointerUp(sahne, { clientX: 130, clientY: 50 });
    expect(koy).not.toHaveBeenCalled();
    fireEvent.pointerDown(sahne, { clientX: 100, clientY: 50 }); fireEvent.pointerUp(sahne, { clientX: 101, clientY: 50 });
    expect(koy).toHaveBeenCalledTimes(1);
    expect(koy.mock.calls[0]![0]).toMatchObject({ nokta: [0.5, 0.5, 1], normal: [0, 0, 1] });
    expect(koy.mock.calls[0]![0].kamera).toHaveProperty('konum');
  });

  it('kesit düzleminin kestiği taraftaki yüzey seçilmez', async () => {
    const koy = vi.fn();
    render(<Model3B data={veri} fa={2} raptiyeKoy={koy} />);
    await bekle();
    const sahne = screen.getByRole('img', { name: '3B model' });
    Object.defineProperty(sahne, 'clientWidth', { value: 200 }); Object.defineProperty(sahne, 'clientHeight', { value: 100 });
    fireEvent.click(screen.getByRole('button', { name: 'Raptiye koy' }));
    fireEvent.change(screen.getByLabelText('Kesit düzlemi'), { target: { value: '50' } });
    izler.kesisim = [{ point: { x: 0.5, y: 0.5, z: 0.9 }, face: { normal: { x: 0, y: 0, z: 1 } } }];
    fireEvent.pointerDown(sahne, { clientX: 100, clientY: 50 }); fireEvent.pointerUp(sahne, { clientX: 100, clientY: 50 });
    expect(koy).not.toHaveBeenCalled();
    izler.kesisim = [{ point: { x: 0.5, y: 0.5, z: 0.4 }, face: { normal: { x: 0, y: 0, z: 1 } } }];
    fireEvent.pointerDown(sahne, { clientX: 100, clientY: 50 }); fireEvent.pointerUp(sahne, { clientX: 100, clientY: 50 });
    expect(koy).toHaveBeenCalledTimes(1);
  });

  it('kamera verilince model o açıya döner (nota tıklayınca açı geri gelir)', async () => {
    const koy = vi.fn();
    render(<Model3B data={veri} fa={2} raptiyeKoy={koy} kamera={{ konum: [7, 8, 9], hedef: [1, 2, 3] }} />);
    await bekle();
    const sahne = screen.getByRole('img', { name: '3B model' });
    Object.defineProperty(sahne, 'clientWidth', { value: 200 }); Object.defineProperty(sahne, 'clientHeight', { value: 100 });
    fireEvent.click(screen.getByRole('button', { name: 'Raptiye koy' }));
    izler.kesisim = [{ point: { x: 0.5, y: 0.5, z: 0.4 }, face: { normal: { x: 0, y: 0, z: 1 } } }];
    fireEvent.pointerDown(sahne, { clientX: 100, clientY: 50 }); fireEvent.pointerUp(sahne, { clientX: 100, clientY: 50 });
    expect(koy.mock.calls[0]![0].kamera).toEqual({ konum: [7, 8, 9], hedef: [1, 2, 3] });
    expect(screen.getByRole('button', { name: 'Otomatik döndür' }).getAttribute('aria-pressed')).toBe('false');
  });
});
