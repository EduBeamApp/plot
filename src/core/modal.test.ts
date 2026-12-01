/**
 * Masses and vibration modes, read from a ModalSolver: a cantilever with a mass at its tip and its
 * own mass along it.
 */
import { describe, expect, it } from 'vitest';
import { type Beam2D, DofID, LinearStaticSolver, ModalSolver } from '@edubeam/fem';
import { modelFromSolver } from './fromSolver';
import { buildStructureScene } from './structure';
import type { SceneItem, SceneText } from './scene';
import { resolveUnits } from './units';
import { valueAt } from './polynomial';

const L = 3;

const cantilever = <S extends ModalSolver | LinearStaticSolver>(solver: S): S => {
  const { domain } = solver;
  domain.createMaterial(1, { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  domain.createCrossSection(1, { a: 28.5e-4, iy: 1943e-8, iz: 142e-8, dyz: 0, h: 0.2, k: 5 / 6, j: 6.98e-8 });
  domain.createNode('a', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
  domain.createNode('b', [L, 0, 0], [DofID.Dx]);
  domain.createBeam2D('1', ['a', 'b'], 1, 1);
  solver.loadCases[0].createNodalMass('b', 500);
  solver.loadCases[0].createBeamMass('1', 22.4);
  return solver;
};

const texts = (items: SceneItem[]) => items.filter((i): i is SceneText => i.kind === 'text');

describe('masses', () => {
  const model = modelFromSolver(cantilever(new LinearStaticSolver()));

  it('are read as loads with their sources', () => {
    expect(model.loads).toEqual([
      { kind: 'nodalMass', node: 'b', mass: 500, source: 'nodalMass:0' },
      { kind: 'memberMass', member: '1', mass: 22.4, source: 'elementMass:0' },
    ]);
  });

  it('are drawn as a ball on the node and dots along the member, with their units', () => {
    const items = buildStructureScene(model, {
      layers: new Set(['members', 'loads']),
      compact: false,
      units: resolveUnits(),
      scale: 60,
      diagramSize: 48,
      deformedSize: 30,
      momentOnTensionSide: true,
      loadLabels: 'ends',
    });
    const loads = items.filter((i) => i.group === 'loads');
    expect(loads.some((i) => i.kind === 'circle' && i.fill === 'tone')).toBe(true);
    expect(loads.some((i) => i.kind === 'path' && i.dash === '0 8')).toBe(true);
    // A mass keeps its unit even where force values are bare numbers.
    expect(texts(loads).map((t) => t.text)).toEqual(['500 kg', '22.4 kg/m']);
  });

  it('take imperial units', () => {
    const items = buildStructureScene(model, {
      layers: new Set(['loads']),
      compact: false,
      units: resolveUnits({ mass: { symbol: 'lb', scale: 2.2046226218 } }),
      scale: 60,
      diagramSize: 48,
      deformedSize: 30,
      momentOnTensionSide: true,
    });
    expect(texts(items)[0].text).toBe('1,102.3 lb');
  });
});

describe('a vibration mode', () => {
  const solver = cantilever(new ModalSolver());
  solver.solve();

  it('carries its shape as u and w, and no forces or reactions', () => {
    const model = modelFromSolver(solver, { mode: 0 });
    const r = model.results!.members['1'];
    const tip = solver.domain.getNode('b').getModeDisplacements(solver.modes[0], [DofID.Dz])[0];
    expect(valueAt(r.w, L)).toBeCloseTo(tip, 12);
    expect(valueAt(r.w, 0)).toBe(0);
    expect(valueAt(r.M, 1)).toBe(0);
    expect(model.results!.reactions).toEqual([]);
    // Between the ends the member bends as its own shapes say it does.
    const shape = solver.domain.elements.get('1')!;
    const { w } = (shape as Beam2D).computeGlobalModeShape(solver.modes[0], 4);
    expect(valueAt(r.w, L / 4)).toBeCloseTo(w[1], 12);
  });

  it('is left out when there is no such mode, or the solver is not modal', () => {
    expect(modelFromSolver(solver, { mode: 99 }).results).toBeUndefined();
    expect(modelFromSolver(cantilever(new LinearStaticSolver()), { mode: 0 }).results).toBeUndefined();
  });
});
