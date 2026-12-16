// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PROGRESSION_FX_PARTS, buildFrostcrystalIsland } from '../src/world/frostcrystalIsland';

/**
 * Pass 5A — the sculpted half of the "Bridge to Completion": five spans, the Crown Vault islet and the
 * station progression FX must exist in both LOD tiers and cost at most 2 extra draw batches.
 */
describe('Pass 5A Bridge to Completion world sculpt', () => {
  for (const lod of ['ultra', 'cozy'] as const) {
    it(`${lod}: five spans + Vault + station FX ride on exactly two extra draw batches`, () => {
      const island = buildFrostcrystalIsland(undefined, { lod });
      const P = island.progression;

      // One merged solid-span mesh + one merged translucent FX mesh, both already counted honestly
      expect(P.spanMesh.name).toBe('completion-bridge-spans');
      expect(P.fxMesh.name).toBe('progression-fx');
      expect(P.spanMesh.parent === island.group).toBe(true);
      expect(P.fxMesh.parent === island.group).toBe(true);
      expect(P.spanMesh.castShadow).toBe(false); // collapsed (unbuilt) spans must never cast a shadow
      let meshes = 0;
      island.group.traverse((o) => {
        if (o === P.spanMesh || o === P.fxMesh) meshes++;
      });
      expect(meshes).toBe(2);
      // Island-only budget leaves room for pets + atmosphere FX + the 2 Build Terrace batches (<= 80 combined)
      expect(island.telemetry.batchCount).toBeLessThanOrEqual(38);
      expect(island.telemetry.pointLightCount).toBeLessThanOrEqual(10);

      // Five spans, mapped to Arena Stars 1..5, all starting as ghosts
      expect(P.spanCount).toBe(5);
      expect(P.uniforms.spanPop.value).toEqual([0, 0, 0, 0, 0]);
      expect(P.spanAnchors).toHaveLength(5);
      expect(P.spanColors).toHaveLength(5);
      expect(new Set(P.spanColors).size).toBe(5); // one prism hue per span
      expect(P.parts.ghost).toHaveLength(5);
      expect(P.stations.map((s) => s.arenaIndex)).toEqual([1, 2, 3, 4, 5]);
      expect(P.parts.veil).toHaveLength(5);
      expect(P.parts.halo).toHaveLength(5);
      expect(P.parts.beacon).toHaveLength(5);
      expect(P.beaconHeight).toBeGreaterThan(8);

      // Every FX part owns its own colour/alpha slot
      const slots = [...P.parts.ghost, ...P.parts.veil, ...P.parts.halo, ...P.parts.beacon, P.parts.vaultDome, P.parts.vaultLock, P.parts.vaultKeyhole];
      expect(slots).toHaveLength(PROGRESSION_FX_PARTS);
      expect(new Set(slots).size).toBe(PROGRESSION_FX_PARTS);
      expect(P.uniforms.parts.value).toHaveLength(PROGRESSION_FX_PARTS);

      island.dispose();
    });
  }

  it('lays the spans out as one continuous arch from the summit landing to the Vault islet', () => {
    const island = buildFrostcrystalIsland(undefined, { lod: 'cozy' });
    const P = island.progression;
    // Sweeping due north (-Z) from Central Sanctuary's North Bridgehead to the Far North Crown Vault Island
    const zs = P.spanAnchors.map((a) => a.z);
    for (let i = 1; i < zs.length; i++) {
      expect(zs[i]).toBeLessThan(zs[i - 1]);
      expect(zs[i - 1] - zs[i]).toBeCloseTo(zs[0] - zs[1], 5);
      expect(P.spanAnchors[i].x).toBeCloseTo(P.spanAnchors[0].x, 5);
    }
    expect(P.landing.z).toBeGreaterThan(zs[0]);
    expect(P.vault.center.z).toBeLessThan(zs[4]);
    // A true arch: the middle span is the crest
    const ys = P.spanAnchors.map((a) => a.y);
    expect(ys[2]).toBeGreaterThan(ys[0]);
    expect(ys[2]).toBeGreaterThan(ys[4]);
    // The gap is real sky: the mid-span arches high over open sky between Sanctuary and the Vault Island
    expect(island.walkHeightAt(P.spanAnchors[2].x, P.spanAnchors[2].z)).toBeLessThan(-100);
    // The Vault islet is real ground, but v5.0 seals the Crown Citadel behind all five Bridge Gates
    expect(island.walkMap.baseHeight(P.vault.center.x, P.vault.center.z + 2.5)).toBeGreaterThan(0);
    expect(island.walkMap.height(P.vault.center.x, P.vault.center.z + 2.5)).toBeLessThan(-100);
    island.walkMap.solid.fill(true);
    expect(island.walkMap.height(P.vault.center.x, P.vault.center.z + 2.5)).toBeGreaterThan(0);
    island.dispose();
  });

  it('seals the Frostcrystal Crown inside a tappable Vault until it is unlocked', () => {
    const island = buildFrostcrystalIsland(undefined, { lod: 'cozy' });
    const V = island.progression.vault;
    expect(V.hitCollider.userData.crownVault).toBe(true);
    expect(V.crownOpenY).toBeGreaterThan(V.crownLockedY);
    expect(V.crownLockedScale).toBeLessThan(1);
    // The crown waits inside the dome, small and sealed
    const crown = island.crownGroup;
    expect(crown.visible).toBe(true);
    expect(crown.position.x).toBeCloseTo(V.center.x, 5);
    expect(crown.position.z).toBeCloseTo(V.center.z, 5);
    expect(crown.position.y).toBeCloseTo(V.crownLockedY, 5);
    expect(crown.position.y - V.center.y).toBeLessThan(V.domeHeight);
    expect(crown.scale.x).toBeCloseTo(V.crownLockedScale, 5);
    // Lock + dome start solid, awakened halos + beacons start dark
    const parts = island.progression.uniforms.parts.value;
    expect(parts[island.progression.parts.vaultLock].w).toBeGreaterThan(0.9);
    expect(parts[island.progression.parts.vaultDome].w).toBeGreaterThan(0.3);
    for (const i of island.progression.parts.halo) expect(parts[i].w).toBe(0);
    for (const i of island.progression.parts.beacon) expect(parts[i].w).toBe(0);
    // Side-on celebration camera looks at the bridge from the Hero Overlook side (+z)
    expect(island.progression.cameraPos.z).toBeGreaterThan(island.progression.cameraTarget.z);
    expect(island.progression.cameraTarget).toBeInstanceOf(THREE.Vector3);
    island.dispose();
  });
});
