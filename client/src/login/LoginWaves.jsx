import { useId } from 'react';

// Ondas decorativas fluidas del encabezado (SVG, sin imágenes rasterizadas).
export function HeaderWaves() {
  const uid = useId().replace(/:/g, '');
  const gradId = `a2-hw-grad-${uid}`;
  return (
    <svg
      className="a2-header-waves"
      viewBox="0 0 1440 160"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#008FEF" />
          <stop offset="100%" stopColor="#003B80" />
        </linearGradient>
      </defs>
      <path
        d="M0 0 C350 175 800 150 1440 35 L1440 160 L0 160 Z"
        fill={`url(#${gradId})`}
      />
      <path
        d="M0 40 C420 180 900 110 1440 65"
        fill="none"
        stroke="#55C6FF"
        strokeWidth="4"
        opacity=".85"
      />
      <path
        d="M0 105 C460 200 1000 30 1440 90 L1440 160 L0 160 Z"
        fill="#EDF3F9"
      />
      <path
        d="M0 105 C460 200 1000 30 1440 90"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3"
      />
    </svg>
  );
}

// Ondas decorativas inferiores.
export function FooterWaves() {
  const uid = useId().replace(/:/g, '');
  const gradId = `a2-fw-grad-${uid}`;
  return (
    <svg
      className="a2-footer-waves"
      viewBox="0 0 1440 150"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#003B80" />
          <stop offset="55%" stopColor="#008FEF" />
          <stop offset="100%" stopColor="#005BC4" />
        </linearGradient>
      </defs>
      <path d="M0 65 C450 190 900 35 1440 10 L1440 150 L0 150 Z" fill="#A9D8F8" />
      <path
        d="M0 85 C500 210 1000 15 1440 30 L1440 150 L0 150 Z"
        fill={`url(#${gradId})`}
      />
      <path d="M0 110 C650 190 950 65 1440 55 L1440 150 L0 150 Z" fill="#031B40" />
    </svg>
  );
}

// Ilustración SVG de estanterías industriales en perspectiva (fondo del
// encabezado). Se usa porque el proyecto no tiene fotografía de almacén.
// Líneas y cajas en tonos azules de baja opacidad.
export function WarehouseArt() {
  return (
    <svg
      className="a2-warehouse-art"
      viewBox="0 0 1200 600"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="a2-wh-sky" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0B3B7A" />
          <stop offset="100%" stopColor="#031B40" />
        </linearGradient>
      </defs>
      <rect width="1200" height="600" fill="url(#a2-wh-sky)" />
      {/* Techo / vigas en perspectiva */}
      <g stroke="#60B9FF" strokeOpacity=".22" strokeWidth="2" fill="none">
        <path d="M420 90 L1200 40" />
        <path d="M420 130 L1200 110" />
        <path d="M860 40 L860 560" />
        <path d="M980 36 L980 560" />
        <path d="M1100 30 L1100 560" />
      </g>
      {/* Estanterías (derecha) */}
      <g stroke="#60B9FF" strokeOpacity=".38" strokeWidth="3" fill="none">
        <path d="M700 190 L700 560" />
        <path d="M820 170 L820 560" />
        <path d="M940 150 L940 560" />
        <path d="M1060 130 L1060 560" />
        <path d="M700 230 L1060 180" />
        <path d="M700 330 L1060 300" />
        <path d="M700 430 L1060 420" />
        <path d="M700 530 L1060 540" />
      </g>
      {/* Cajas sobre estanterías */}
      <g fill="#008FEF" fillOpacity=".2" stroke="#8FD0FF" strokeOpacity=".5" strokeWidth="2">
        <rect x="716" y="190" width="38" height="38" />
        <rect x="760" y="196" width="42" height="32" />
        <rect x="836" y="176" width="40" height="46" />
        <rect x="884" y="182" width="36" height="40" />
        <rect x="954" y="158" width="44" height="40" />
        <rect x="1004" y="164" width="36" height="34" />
        <rect x="716" y="290" width="46" height="38" />
        <rect x="770" y="296" width="34" height="32" />
        <rect x="836" y="276" width="42" height="46" />
        <rect x="886" y="282" width="38" height="40" />
        <rect x="954" y="258" width="40" height="40" />
        <rect x="1000" y="264" width="44" height="34" />
        <rect x="716" y="390" width="40" height="38" />
        <rect x="764" y="396" width="44" height="32" />
        <rect x="836" y="380" width="38" height="48" />
        <rect x="880" y="386" width="44" height="42" />
        <rect x="954" y="368" width="40" height="50" />
        <rect x="1000" y="374" width="44" height="44" />
        <rect x="716" y="490" width="44" height="38" />
        <rect x="768" y="496" width="36" height="32" />
        <rect x="836" y="480" width="42" height="48" />
        <rect x="886" y="486" width="38" height="42" />
        <rect x="954" y="478" width="44" height="50" />
        <rect x="1004" y="484" width="40" height="44" />
      </g>
      {/* Pasillo en perspectiva */}
      <g stroke="#60B9FF" strokeOpacity=".14" strokeWidth="2">
        <path d="M420 560 L1200 560" />
        <path d="M520 470 L700 470" />
        <path d="M560 400 L700 400" />
        <path d="M600 340 L700 340" />
      </g>
      {/* Luz superior */}
      <ellipse cx="820" cy="120" rx="220" ry="46" fill="#60B9FF" fillOpacity=".08" />
    </svg>
  );
}

// Logo de ARUCA como SVG lineal (usado en el encabezado del login).
export function BrandMark({ className = '', size = 44 }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M32 6 56 19v26L32 58 8 45V19L32 6Z"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M32 20 20 26.5v14L32 47l12-6.5v-14L32 20Z"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path d="M20 26.5 32 33l12-6.5M32 33v14" stroke="currentColor" strokeWidth="2.4" />
    </svg>
  );
}