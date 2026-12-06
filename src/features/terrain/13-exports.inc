  const AstroNotesTerrain = {
    MAX_POINTS, DEFAULT_STEPS, OBSERVATION_DECKS, decksFor, deckLabel, structureHeight, isLookout,
    destination, currentRidgeTile, ridgeSampleCoverage, prepareRidgeDestination, prepareRidgeElevation, prepareInverseRegion, bearing, distanceKm, inverse,
    fetchElevations, elevations, elevationFromTile, tileElevations, groundElevation, inJapan, resolveObserver,
    measureHorizon, horizonFunction, combinedHorizon,
    urbanHorizon, buildingHeightM, buildingAt, buildingsAlong, gsiBuildingsAlong, GSI_BUILDING_MIN_M, wikidataHeight, OVERPASS, flatProfile, locationScope, searchLocationScope, gsiLocationScope, parseLatLon, parseMapLink, isShortMapLink, urbanCacheKey,
    profileToward, stepsFor, EYE_HEIGHT_PRESETS, searchPlaceIndex, normName,
    waterAt, decodeWaterLayer, obstacleKind,
  };
  global.AstroNotesTerrain = AstroNotesTerrain;
  if (typeof module !== "undefined" && module.exports) module.exports = AstroNotesTerrain;
})(typeof globalThis !== "undefined" ? globalThis : window);

/* Legacy global names remain aliases for cached integrations. */
if(typeof AstroNotes!=='undefined')globalThis.Sorami=AstroNotes;if(typeof AstroNotesAstro!=='undefined')globalThis.SoramiAstro=AstroNotesAstro;if(typeof AstroNotesTerrain!=='undefined')globalThis.SoramiTerrain=AstroNotesTerrain;
