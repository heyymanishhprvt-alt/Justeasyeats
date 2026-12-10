import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  X,
  MapPin,
  Navigation,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Search,
  Crosshair,
  Train,
} from 'lucide-react';
import { checkServiceability } from '../shared/orderEngine';
import type { BusinessSettings, UserAddress } from '../shared/types';

interface LocationPickerModalProps {
  open: boolean;
  onClose: () => void;
  isAuthenticated: boolean;
  addresses: UserAddress[];
  selectedAddressId: string | null;
  settings: BusinessSettings;
  onSelectAddress: (id: string) => void;
  onCreateAddress: (payload: {
    label: string;
    line1: string;
    area: string;
    city: string;
    pincode: string;
    lat: number;
    lng: number;
    isDefault: boolean;
  }) => Promise<void>;
  onDeleteAddress: (id: string) => Promise<void>;
}

interface PinCandidate {
  area: string;
  pincode: string;
  lat: number;
  lng: number;
  suggestedLine1?: string;
}

const MANENDRAGARH_PRESETS: { id: string; name: string; pincode: string; lat: number; lng: number }[] = [
  { id: 'z_ring', name: 'Ring Road', pincode: '497442', lat: 23.2065, lng: 82.1972 },
  { id: 'z_station', name: 'Manendragarh Railway Station', pincode: '497442', lat: 23.2018, lng: 82.2035 },
  { id: 'z_vivekanand', name: 'Vivekanand Colony', pincode: '497442', lat: 23.212, lng: 82.208 },
  { id: 'z_boridand', name: 'Boridand', pincode: '497442', lat: 23.235, lng: 82.226 },
  { id: 'z_chirmiri', name: 'Chirmiri Highway (Outside Zone)', pincode: '497449', lat: 23.135, lng: 82.31 },
];

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

function approxKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * 111;
  const dLng = (lng2 - lng1) * 102;
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

function inferNearestManendragarhZone(
  lat: number,
  lng: number,
  fallbackArea = 'Current GPS Pin',
): { area: string; pincode: string } {
  let closest = MANENDRAGARH_PRESETS[0];
  let minKm = Infinity;
  for (const preset of MANENDRAGARH_PRESETS) {
    const d = approxKm(lat, lng, preset.lat, preset.lng);
    if (d < minKm) {
      minKm = d;
      closest = preset;
    }
  }
  if (minKm <= 1.8) {
    return {
      area: closest.name.split(' (')[0],
      pincode: closest.pincode,
    };
  }
  return { area: fallbackArea, pincode: '497442' };
}

function isQuotaError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err);
  return (
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('QuotaExceeded') ||
    msg.includes('429')
  );
}

const MapCameraSync: React.FC<{ lat: number; lng: number }> = ({ lat, lng }) => {
  const map = useMap();
  const prevRef = useRef<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (!map) return;
    if (
      prevRef.current &&
      Math.abs(prevRef.current.lat - lat) < 0.00001 &&
      Math.abs(prevRef.current.lng - lng) < 0.00001
    ) {
      return;
    }
    prevRef.current = { lat, lng };
    map.panTo({ lat, lng });
  }, [map, lat, lng]);

  return null;
};

interface PlacesLocationLike {
  lat: (() => number) | number;
  lng: (() => number) | number;
}

interface PlacesPredictionLike {
  placeId?: string;
  text: { text: string };
  mainText?: { text: string };
  secondaryText?: { text: string };
  toPlace: () => {
    displayName?: string;
    formattedAddress?: string;
    location?: PlacesLocationLike;
    fetchFields: (opts: { fields: string[] }) => Promise<unknown>;
  };
}

interface PlacesSuggestionItem {
  placePrediction?: PlacesPredictionLike;
}

/**
 * Places API (New) Autocomplete using AutocompleteSuggestion + AutocompleteSessionToken + place.fetchFields.
 * Reference: https://developers.google.com/maps/documentation/javascript/place-autocomplete-data?utm_campaign=gmp_mcp_codeassist_v1_aistudio
 */
const GooglePlacesSearchInput: React.FC<{
  onSelectPlace: (pin: PinCandidate) => void;
}> = ({ onSelectPlace }) => {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlacesSuggestionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const sessionTokenRef = useRef<unknown>(null);
  const lastFailedQueryRef = useRef<string | null>(null);

  useEffect(() => {
    if (!placesLib) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearchError(null);
      lastFailedQueryRef.current = null;
      return;
    }
    if (lastFailedQueryRef.current === trimmed) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const lib = placesLib as unknown as {
          AutocompleteSessionToken: new () => unknown;
          AutocompleteSuggestion: {
            fetchAutocompleteSuggestions: (req: Record<string, unknown>) => Promise<{
              suggestions?: PlacesSuggestionItem[];
            }>;
          };
        };
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new lib.AutocompleteSessionToken();
        }
        setLoading(true);
        setSearchError(null);
        const res = await lib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['in'],
          locationBias: {
            north: 23.32,
            south: 23.08,
            east: 82.34,
            west: 82.06,
          },
        });
        if (!cancelled) {
          setSuggestions(res.suggestions ?? []);
        }
      } catch (err) {
        lastFailedQueryRef.current = trimmed;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (!cancelled) {
          setSuggestions([]);
          setSearchError('Autocomplete unavailable right now — tap anywhere on the map to drop your pin.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, query]);

  const handleChooseSuggestion = useCallback(
    async (suggestion: PlacesSuggestionItem) => {
      const pred = suggestion.placePrediction;
      if (!pred) return;
      try {
        const place = pred.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });
        const loc = place.location;
        if (loc) {
          const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
          const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
          const formatted = place.formattedAddress || pred.text?.text || 'Manendragarh';
          const pinMatch = formatted.match(/\b(\d{6})\b/);
          onSelectPlace({
            area: place.displayName || pred.mainText?.text || 'Manendragarh',
            pincode: pinMatch?.[1] || '497442',
            lat,
            lng,
            suggestedLine1: formatted,
          });
        }
      } catch (err) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      } finally {
        sessionTokenRef.current = null;
        setSuggestions([]);
        setQuery('');
      }
    },
    [onSelectPlace],
  );

  return (
    <div className="relative">
      <Search
        className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
        aria-hidden="true"
      />
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search street, landmark, or station in Manendragarh..."
        aria-label="Search delivery address with Google Maps"
        className="w-full h-11 pl-10 pr-4 rounded-xl border border-zinc-300 text-sm focus:border-[#ff2f2f] focus:outline-none bg-white"
      />
      {loading && (
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-zinc-400">
          Searching...
        </span>
      )}
      {searchError && (
        <p className="text-[11px] text-amber-700 mt-1 px-1">{searchError}</p>
      )}
      {suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 top-12 z-30 bg-white border border-zinc-200 rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-zinc-100"
        >
          {suggestions.map((s, idx) => (
            <li key={s.placePrediction?.placeId ?? idx}>
              <button
                type="button"
                onClick={() => handleChooseSuggestion(s)}
                className="w-full px-3.5 py-2.5 text-left text-xs hover:bg-zinc-50 flex items-start gap-2 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5 text-[#ff2f2f] mt-0.5 shrink-0" />
                <span className="text-zinc-800 font-medium">{s.placePrediction?.text.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const LocationPickerModal: React.FC<LocationPickerModalProps> = ({
  open,
  onClose,
  isAuthenticated,
  addresses,
  selectedAddressId,
  settings,
  onSelectAddress,
  onCreateAddress,
  onDeleteAddress,
}) => {
  const [mode, setMode] = useState<'list' | 'add'>('list');
  const [pin, setPin] = useState<PinCandidate>({
    area: MANENDRAGARH_PRESETS[0].name,
    pincode: MANENDRAGARH_PRESETS[0].pincode,
    lat: MANENDRAGARH_PRESETS[0].lat,
    lng: MANENDRAGARH_PRESETS[0].lng,
  });
  const [label, setLabel] = useState('Home');
  const [line1, setLine1] = useState('');
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mapsQuotaFailed, setMapsQuotaFailed] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const touchStartYRef = useRef<number | null>(null);

  useEffect(() => {
    const onQuota = () => setMapsQuotaFailed(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  if (!open) return null;

  const pinServiceability = checkServiceability(pin.lat, pin.lng, settings);
  const canRenderGoogleMap = Boolean(MAPS_API_KEY) && !mapsQuotaFailed;

  const handleUseCurrentLocation = () => {
    setError(null);
    setGeoNotice('Requesting live GPS to pinpoint your delivery address and check 8 km availability.');
    if (!navigator.geolocation) {
      setError('Location services are unavailable on this browser. Please tap the map or choose an area pin below.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        const inferred = inferNearestManendragarhZone(lat, lng, 'Current GPS Pin');
        setPin({
          area: inferred.area,
          pincode: inferred.pincode,
          lat,
          lng,
        });
        setGeoNotice(`GPS locked (${lat.toFixed(4)}, ${lng.toFixed(4)}) — drag or tap the map to adjust.`);
      },
      (geoErr) => {
        setLocating(false);
        if (geoErr.code === 1) {
          setGeoNotice(
            'Location access was denied. Allow Location in your browser site settings, or search / tap the map below.',
          );
        } else if (geoErr.code === 3) {
          setGeoNotice(
            'GPS signal timed out — tap anywhere on the map or choose a Manendragarh zone below.',
          );
        } else {
          setGeoNotice(
            'Unable to read GPS coordinates right now — pick any Manendragarh area pin or search above.',
          );
        }
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 30000 },
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!line1.trim()) {
      setError('Please enter your flat, house number, coach/seat, or street address.');
      return;
    }
    if (!pinServiceability.serviceable) {
      setError(
        `Location is outside our ${settings.maxDeliveryRadiusKm} km delivery area (${pinServiceability.distanceKm} km away). Please pick a closer area.`,
      );
      return;
    }
    setSaving(true);
    try {
      await onCreateAddress({
        label: label.trim() || 'Other',
        line1: line1.trim(),
        area: pin.area,
        city: 'Manendragarh',
        pincode: pin.pincode,
        lat: pin.lat,
        lng: pin.lng,
        isDefault: true,
      });
      setLine1('');
      setMode('list');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save address.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-picker-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        style={dragOffsetY > 0 ? { transform: `translateY(${dragOffsetY}px)` } : undefined}
        className="w-full sm:max-w-xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl flex flex-col animate-modal-in transition-transform duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="sm:hidden pt-2.5 pb-1 flex justify-center bg-white touch-none cursor-grab"
          onTouchStart={(e) => {
            touchStartYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(e) => {
            if (touchStartYRef.current === null) return;
            const delta = (e.touches[0]?.clientY ?? 0) - touchStartYRef.current;
            if (delta > 0) setDragOffsetY(delta);
          }}
          onTouchEnd={() => {
            if (dragOffsetY > 90) {
              onClose();
            }
            setDragOffsetY(0);
            touchStartYRef.current = null;
          }}
        >
          <span className="w-10 h-1.5 rounded-full bg-zinc-300" aria-hidden="true" />
        </div>

        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-4">
          <h2 id="location-picker-title" className="text-lg font-bold text-zinc-950">
            {mode === 'list' ? 'Select Delivery Location' : 'Pin Delivery Location'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location selector"
            className="w-9 h-9 rounded-full hover:bg-zinc-100 flex items-center justify-center text-zinc-600 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {mode === 'list' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('add');
                }}
                className="w-full p-4 rounded-2xl bg-[#ff2f2f] hover:bg-[#e02020] text-white flex items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 text-left">
                  <span className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <Plus className="w-5 h-5" />
                  </span>
                  <div>
                    <div className="text-sm font-bold">Add New Address on Map</div>
                    <div className="text-xs text-white/85">
                      Google Maps search, GPS pin & {settings.maxDeliveryRadiusKm} km check
                    </div>
                  </div>
                </div>
                <Navigation className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-500">
                  {isAuthenticated ? 'Saved Addresses' : 'Saved & Quick Delivery Zones'}
                </h3>
                {addresses.length === 0 ? (
                  <div className="rounded-2xl border border-zinc-200 p-8 text-center text-sm text-zinc-500">
                    No addresses saved yet. Add your first delivery location above.
                  </div>
                ) : (
                  addresses.map((addr) => {
                    const isSelected = addr.id === selectedAddressId;
                    const svc = checkServiceability(addr.lat, addr.lng, settings);
                    const isTrain = addr.label.toLowerCase().includes('train');
                    return (
                      <div
                        key={addr.id}
                        className={`p-4 rounded-2xl border flex items-start justify-between gap-3 transition-colors ${
                          isSelected
                            ? 'border-[#ff2f2f] bg-[#fff1f1]/50'
                            : 'border-zinc-200 bg-white hover:border-zinc-300'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectAddress(addr.id);
                            onClose();
                          }}
                          className="flex-1 text-left flex items-start gap-3 cursor-pointer"
                        >
                          {isTrain ? (
                            <Train
                              className={`w-5 h-5 mt-0.5 shrink-0 ${
                                isSelected ? 'text-[#ff2f2f]' : 'text-emerald-700'
                              }`}
                            />
                          ) : (
                            <MapPin
                              className={`w-5 h-5 mt-0.5 shrink-0 ${
                                isSelected ? 'text-[#ff2f2f]' : 'text-zinc-400'
                              }`}
                            />
                          )}
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 text-sm font-bold text-zinc-950">
                              <span>{addr.label}</span>
                              {isSelected && (
                                <span className="text-xs font-semibold text-[#ff2f2f]">
                                  · Active
                                </span>
                              )}
                            </div>
                            <p className="text-xs sm:text-sm text-zinc-600">
                              {addr.line1}, {addr.area}, {addr.city} - {addr.pincode}
                            </p>
                            <p
                              className={`text-xs font-medium tabular-nums ${
                                svc.serviceable ? 'text-[#15803D]' : 'text-[#ff2f2f]'
                              }`}
                            >
                              {svc.serviceable
                                ? `${svc.distanceKm} km from hub · Serviceable`
                                : `${svc.distanceKm} km away · Outside ${svc.maxRadiusKm} km area`}
                            </p>
                          </div>
                        </button>
                        {addresses.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteAddress(addr.id)}
                            aria-label={`Delete ${addr.label} address`}
                            className="w-9 h-9 rounded-lg text-zinc-400 hover:text-[#ff2f2f] hover:bg-red-50 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              {/* GPS Button + 1-line Permission Explanation */}
              <div className="space-y-1.5">
                <button
                  type="button"
                  disabled={locating}
                  onClick={handleUseCurrentLocation}
                  className="w-full h-11 px-4 rounded-xl border border-[#ff2f2f]/30 bg-[#fff1f1] hover:bg-[#ffe4e4] text-[#ff2f2f] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Crosshair className="w-4 h-4" aria-hidden="true" />
                  <span>{locating ? 'Locating your GPS position...' : 'Use My Current Location'}</span>
                </button>
                <p className="text-[11px] text-zinc-500 text-center">
                  {geoNotice ??
                    'We ask for GPS only when you tap this button to pinpoint your Manendragarh delivery address.'}
                </p>
              </div>

              {/* Google Maps Platform Interactive Map + Places API (New) Autocomplete */}
              {canRenderGoogleMap ? (
                <APIProvider
                  apiKey={MAPS_API_KEY}
                  libraries={['places', 'marker']}
                  language="en"
                  region="IN"
                >
                  <div className="space-y-3">
                    <GooglePlacesSearchInput
                      onSelectPlace={(nextPin) => {
                        setPin(nextPin);
                        if (nextPin.suggestedLine1 && !line1.trim()) {
                          setLine1(nextPin.suggestedLine1);
                        }
                      }}
                    />

                    {/* Explicit height container (CF2) + mandatory mapId & attribution ID (CF9) */}
                    <div
                      data-testid="google-map-container"
                      className="w-full h-56 sm:h-64 rounded-2xl overflow-hidden border border-zinc-200 shadow-2xs"
                    >
                      <GoogleMap
                        mapId="DEMO_MAP_ID"
                        defaultZoom={14}
                        defaultCenter={{ lat: pin.lat, lng: pin.lng }}
                        gestureHandling="greedy"
                        streetViewControl={false}
                        mapTypeControl={false}
                        internalUsageAttributionIds={[
                          'gmp_mcp_codeassist_v1_aistudio',
                          'gmp_git_agentskills_v1',
                        ]}
                        onClick={(ev) => {
                          const ll = ev.detail.latLng;
                          if (ll) {
                            const lat = Number(ll.lat.toFixed(5));
                            const lng = Number(ll.lng.toFixed(5));
                            const inferred = inferNearestManendragarhZone(lat, lng, 'Pinned Location');
                            setPin({
                              area: inferred.area,
                              pincode: inferred.pincode,
                              lat,
                              lng,
                            });
                          }
                        }}
                      >
                        <MapCameraSync lat={pin.lat} lng={pin.lng} />
                        <AdvancedMarker
                          position={{ lat: pin.lat, lng: pin.lng }}
                          title={pin.area}
                          draggable
                          onDragEnd={(ev) => {
                            const ll = ev.latLng;
                            if (ll) {
                              const lat = Number(ll.lat().toFixed(5));
                              const lng = Number(ll.lng().toFixed(5));
                              const inferred = inferNearestManendragarhZone(lat, lng, 'Pinned Location');
                              setPin({
                                area: inferred.area,
                                pincode: inferred.pincode,
                                lat,
                                lng,
                              });
                            }
                          }}
                        >
                          <Pin
                            background="#ff2f2f"
                            borderColor="#b91c1c"
                            glyphColor="#ffffff"
                          />
                        </AdvancedMarker>
                      </GoogleMap>
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      Tap anywhere on the map or drag the red pin to fine-tune your exact doorstep.
                    </p>
                  </div>
                </APIProvider>
              ) : (
                <div className="p-3.5 rounded-2xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-600">
                  Select a Manendragarh neighborhood pin below to set your delivery coordinates and
                  check {settings.maxDeliveryRadiusKm} km serviceability.
                </div>
              )}

              {/* Quick Manendragarh Area Pins */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-zinc-600">
                  Quick Manendragarh Zones
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {MANENDRAGARH_PRESETS.map((zone) => {
                    const active =
                      Math.abs(pin.lat - zone.lat) < 0.001 &&
                      Math.abs(pin.lng - zone.lng) < 0.001;
                    return (
                      <button
                        key={zone.id}
                        type="button"
                        onClick={() => {
                          setPin({
                            area: zone.name,
                            pincode: zone.pincode,
                            lat: zone.lat,
                            lng: zone.lng,
                          });
                          if (zone.id === 'z_station') setLabel('Train Delivery');
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#ff2f2f] text-white border-[#ff2f2f]'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        {zone.name.split(' (')[0]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Serviceability Feedback */}
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                  pinServiceability.serviceable
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {pinServiceability.serviceable ? (
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#ff2f2f] shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-semibold">
                    {pin.area} ({pinServiceability.distanceKm} km from hub)
                  </div>
                  <div>
                    {pinServiceability.serviceable
                      ? 'Great news — Easy Eats delivers here in 15–20 minutes.'
                      : `Location is outside our delivery area (${settings.maxDeliveryRadiusKm} km). Please select a closer location.`}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {['Home', 'Work', 'Train Delivery', 'Other'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setLabel(preset)}
                    className={`py-2.5 px-1 text-[11px] font-semibold rounded-xl border cursor-pointer truncate ${
                      label === preset
                        ? 'bg-zinc-950 text-white border-zinc-950'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div>
                <label
                  htmlFor="addr-line1"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  {label === 'Train Delivery'
                    ? 'Train Number, Coach & Seat (e.g. Train 18241, Coach B2 Seat 14)'
                    : 'House / Flat / Floor / Street'}
                </label>
                <input
                  id="addr-line1"
                  type="text"
                  value={line1}
                  onChange={(e) => setLine1(e.target.value)}
                  placeholder={
                    label === 'Train Delivery'
                      ? 'e.g. Platform 1, Coach B2 Seat 14, PNR 2345678901'
                      : 'e.g. Flat 204, Green Park Avenue'
                  }
                  className="w-full h-11 px-3.5 rounded-xl border border-zinc-300 text-sm focus:border-[#ff2f2f] focus:outline-none"
                />
              </div>

              {error && (
                <p role="alert" className="text-xs font-semibold text-[#ff2f2f]">
                  {error}
                </p>
              )}

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setMode('list')}
                  className="px-4 h-11 rounded-xl border border-zinc-200 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={saving || !pinServiceability.serviceable}
                  className="flex-1 h-11 rounded-xl bg-[#ff2f2f] hover:bg-[#e02020] disabled:bg-zinc-300 disabled:text-zinc-500 text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  {!pinServiceability.serviceable
                    ? 'Location Unserviceable'
                    : saving
                      ? 'Saving...'
                      : 'Save & Use Location'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
