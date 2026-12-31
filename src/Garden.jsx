// Original vector landscape. All artwork is rendered locally.
function Tower({ x, y, scale = 1 }) {
  return (
    <g
      transform={'translate(' + x + ' ' + y + ') scale(' + scale + ')'}
      stroke="#dfbd79"
      strokeWidth=".9"
      fill="#123b3d"
    >
      <path d="M0 0V30m-3-13h6M-8 42Q-12 32 0 23Q12 32 8 42Z" />
      <circle cy="13" r="2" fill="#d4b476" />
      <path d="M-7 43h14v21h-14zM-4 65h8l8 208h-24z" />
      <path d="M-3 47v12M0 47v12M3 47v12M-2 79l-2 90M2 79l3 90" strokeWidth="1.5" />
      {[62, 106, 163].map((v, i) => (
        <g key={v} transform={'translate(0 ' + v + ') scale(' + (1 + i * 0.17) + ')'}>
          <path d="M-11 0h22v5l-6 7H-5l-6-7zM-11 5h22" />
          <path d="M-9 0v4m3-4v4m3-4v4m3-4v4m3-4v4m3-4v4m3-4v4" />
        </g>
      ))}
    </g>
  );
}
function Dome({ x, y, scale = 1 }) {
  return (
    <g
      transform={'translate(' + x + ' ' + y + ') scale(' + scale + ')'}
      stroke="#dcbb7e"
      strokeWidth="1.1"
      fill="#144345"
    >
      <path d="M0 0V40M-5 30H5M-4 19H4" />
      <circle cy="24" r="2.5" fill="#e8bd70" />
      <path d="M0 14a7 7 0 1 1 4-13A6 6 0 0 0 6 11Q3 14 0 14" fill="#ffda90" stroke="none" />
      <path d="M-66 125C-98 67-19 59 0 34C19 59 98 67 66 125Z" fill="url(#dome)" />
      {[-0.87, -0.65, -0.35, 0, 0.35, 0.65, 0.87].map((k) => (
        <path
          key={k}
          transform={'scale(' + k + ' 1)'}
          d="M0 35C19 59 98 67 66 125"
          fill="none"
          opacity=".59"
        />
      ))}
      <path d="M-68 125H68v7H-68zM-64 133H64v26H-64zM-68 155H68v6H-68z" />
      {Array.from({ length: 11 }, (_, i) => (
        <path
          key={i}
          transform={'translate(' + (i - 5) * 11 + ' 0)'}
          d="M-3 151v-9l3-4 3 4v9"
          fill="#d0a866"
          opacity=".85"
        />
      ))}
    </g>
  );
}
function Frond({ x, y, scale, angle }) {
  return (
    <g
      transform={'translate(' + x + ' ' + y + ') rotate(' + angle + ') scale(' + scale + ')'}
      fill="#0a282b"
      stroke="#cda968"
      strokeWidth=".7"
    >
      <path d="M0 0Q-42-73 0-197" fill="none" strokeWidth="1.5" />
      {Array.from({ length: 9 }, (_, i) => (
        <g
          key={i}
          transform={
            'translate(' +
            (-18 + Math.pow(i - 4, 2) * 0.8) +
            ' ' +
            (-18 - 19 * i) +
            ') rotate(' +
            (i * 4 - 18) +
            ') scale(' +
            (1 - i * 0.066) +
            ')'
          }
        >
          <path d="M0 0Q15-40 59-41Q30-11 0 0M-1-9Q-30-11-47-58Q-5-43-1-9" />
          <path d="M0 0L44-33M0-9L-36-45" fill="none" opacity=".7" />
        </g>
      ))}
    </g>
  );
}
export default function Garden() {
  return (
    <svg className="garden" viewBox="0 0 680 450" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="dome">
          <stop stopColor="#175354" />
          <stop offset=".37" stopColor="#30736a" />
          <stop offset="1" stopColor="#092d33" />
        </linearGradient>
        <linearGradient id="haze" x2="0" y2="1">
          <stop stopColor="#eac480" stopOpacity="0" />
          <stop offset=".75" stopColor="#dba764" stopOpacity=".58" />
          <stop offset="1" stopColor="#e6bc81" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="sun" x2=".2" y2="1">
          <stop stopColor="#ffdfa0" />
          <stop offset="1" stopColor="#d2934a" />
        </linearGradient>
        <linearGradient id="night" x2="0" y2="1">
          <stop stopColor="#082b2e" stopOpacity="0" />
          <stop offset="1" stopColor="#061f24" />
        </linearGradient>
        <pattern id="arches" width="23" height="52" patternUnits="userSpaceOnUse">
          <path
            d="M3 52V25Q3 17 11.5 12Q20 17 20 25V52"
            fill="#092c31"
            stroke="#d2ae70"
            strokeWidth=".8"
          />
          <path d="M9 32v-7l2.5-3 2.5 3v7" fill="#f9c975" />
        </pattern>
      </defs>
      <rect width="680" height="330" y="30" fill="url(#haze)" />
      <circle cx="340" cy="236" r="123" fill="url(#sun)" />
      {[131, 136, 154].map((r) => (
        <circle
          key={r}
          cx="340"
          cy="236"
          r={r}
          fill="none"
          stroke="#ffdf97"
          opacity=".42"
          strokeWidth=".8"
        />
      ))}
      <g stroke="#f6d598" opacity=".48" strokeLinecap="round">
        <path d="M0 174h136m-32 5h111m-129 9h58m33-23h72M18 217h245m-154-6h69m210-43h121m-46-5h124m-170 36h178m-87 7h131m-34-34h75" />
      </g>
      <path d="M0 207Q81 240 164 230T367 268T680 193V360H0Z" fill="#467065" />
      <path d="M0 231Q120 262 198 249T372 289T680 215V360H0Z" fill="#285451" />
      <g fill="#1b4544">
        {Array.from({ length: 58 }, (_, i) => {
          const h = 212 + ((i * 83) % 49),
            x = i * 12;
          return (
            <g key={i}>
              <rect x={x} y={h} width="14" height="118" />
              {i % 4 === 0 && <circle cx={x + 6} cy={h} r="7" />}
            </g>
          );
        })}
      </g>
      <g stroke="#102f32" fill="none" strokeWidth="1.7" strokeLinecap="round">
        <path d="M193 141q6-1 10 5q3-8 10-9m-38-12q4 0 7 4q3-5 7-6m267-1q6 0 11 6q2-7 8-8m5 18q4-1 7 3q4-5 8-6" />
      </g>
      <Tower x={119} y={145} scale={0.72} />
      <Tower x={561} y={145} scale={0.72} />
      <Tower x={230} y={84} scale={0.95} />
      <Tower x={450} y={84} scale={0.95} />
      <Dome x={340} y={106} />
      <Dome x={198} y={184} scale={0.64} />
      <Dome x={482} y={184} scale={0.64} />
      <g stroke="#d5ad6b" fill="#103c3e">
        <path d="M80 289H600V366H80zM102 282H578v7H102z" />
        <path d="M137 290h406v61H137z" fill="url(#arches)" />
        <path d="M253 264h174v103H253zM247 258h186v8H247z" />
        <path d="M265 274h150v77H265z" fill="url(#arches)" />
        <path d="M296 245h88v119h-88zM291 241h98v7H291z" />
        <path d="M305 355v-59q0-21 35-39q35 18 35 39v59z" fill="#0b282b" />
        <path d="M312 351v-51q0-21 28-35q28 14 28 35v51z" fill="#b8874a" />
        <path d="M315 351v-51q0-17 25-31q25 14 25 31v51z" fill="#114043" />
        <path d="M327 351v-48q0-11 13-18q13 7 13 18v48z" fill="#ecc17a" />
        <path d="M340 285v66M331 292v60m18-60v60M327 316h26M327 300h26" />
      </g>
      <path
        d="M0 262Q57 263 85 313Q154 278 215 339Q370 362 470 319Q573 283 680 264V450H0Z"
        fill="#0b3235"
      />
      <rect y="275" width="680" height="175" fill="url(#night)" />
      {[false, true].map((mirror) => (
        <g key={String(mirror)} transform={mirror ? 'translate(680 0) scale(-1 1)' : undefined}>
          <Frond x={12} y={385} scale={1.35} angle={14} />
          <Frond x={60} y={446} scale={1.15} angle={39} />
          <Frond x={60} y={477} scale={0.92} angle={62} />
        </g>
      ))}
    </svg>
  );
}
