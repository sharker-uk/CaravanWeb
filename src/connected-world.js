/* The walking scene uses continuous park-tile units on both sides of the gate. */
(function(root){
    'use strict';
    const farm = {west: 8, north: 0, east: 60, south: 40};
    const gate = {x: farm.west, y: 25, minY: 24, maxY: 26};
    const radius = 0.18;
    const treeTrunk = {x: .5, y: .75, radius: .17};

    function clearsTrunk(x,y,tx,ty){
        return Math.hypot(x-tx-treeTrunk.x,y-ty-treeTrunk.y)>=radius+treeTrunk.radius;
    }

    // One uniform map-unit conversion, anchored at the playable park gate.
    function placeVillage(village) {
        const p = village.park;
        const [gx, gy] = village.nodes.parkGate;
        const scale = p.w / p.gridWidth;
        if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(gx) || !Number.isFinite(gy))
            throw Error('Invalid village scale or gate anchor');
        return {
            toVillage: (px, py) => [gx + (px - gate.x)*scale, gy + (py - gate.y)*scale],
            toScene: ([x,y]) => [gate.x + (x-gx)/scale, gate.y + (y-gy)/scale],
            toSceneLength: length => length/scale
        };
    }

    function inFarm(x, y) {
        return x >= farm.west && x < farm.east && y >= farm.north && y < farm.south;
    }

    function usesFarmBoundary(state) {
        return state.land?.enabled === true && !state.parkPackageId;
    }

    // One world-space tile resolver for the original park, every expansion
    // parcel and the public village. No field-specific movement branches.
    function tileWalkable(state, tx, ty, village, placement) {
        const parcels=root.CaravanLandParcels;
        const parcel=parcels?.inParcel(tx,ty);
        if(parcel){
            return root.CaravanExternalTerrain?.canEnter(state,tx,ty)===true;
        }
        if(inFarm(tx+.5,ty+.5))
            return root.GameState?.getTileProperties(state,tx,ty)?.walkable===true;
        if(!village||!placement)return false;
        const [vx,vy]=placement.toVillage(tx+.5,ty+.5);
        return root.CaravanVillageMovement?.canWalk(village,vx,vy)===true;
    }
    function canOccupy(state,x,y,village,placement,canOccupyPark){
        if(!usesFarmBoundary(state))return canOccupyPark(state,x,y);
        // Keep the original public gate's narrow opening. All other
        // transitions are resolved by the same tile-space collision rules.
        const nearGate=Math.abs(x-gate.x)<radius &&
            y>=farm.north-radius&&y<farm.south+radius;
        if(nearGate&&(y-radius<gate.minY||y+radius>gate.maxY||!village))return false;
        return [[0,0],[-radius,-radius],[radius,-radius],[-radius,radius],[radius,radius]]
            .every(([dx,dy])=>{
                const sx=x+dx,sy=y+dy;
                const tx=Math.floor(sx),ty=Math.floor(sy);
                const parcel=root.CaravanLandParcels?.inParcel(tx,ty);
                if(parcel){
                    const terrain=root.CaravanExternalTerrain;
                    if(terrain?.getTile?.(state,tx,ty)?.nature==='tree')return clearsTrunk(x,y,tx,ty);
                    return terrain?.canEnter(state,tx,ty)===true;
                }
                if(inFarm(sx,sy)){
                    const isTree=state.tiles?.[ty]?.[tx]?.nature==='tree';
                    if(isTree&&!clearsTrunk(x,y,tx,ty))return false;
                    return root.GameState?.getTileProperties(state,tx,ty,isTree)?.walkable===true;
                }
                if(!village||!placement)return false;
                const [vx,vy]=placement.toVillage(sx,sy);
                return root.CaravanVillageMovement.canWalk(village,vx,vy);
            });
    }

    const api = {farm, gate, treeTrunk, placeVillage, inFarm, usesFarmBoundary, tileWalkable, canOccupy};
    root.CaravanConnectedWorld = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
