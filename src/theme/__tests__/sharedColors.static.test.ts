import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '../../..');

// Every app source file takes its colours from the theme, new ones included.
const FILES = [
  'App.tsx',
  ...['src/screens', 'src/components', 'src/navigation'].flatMap((dir) =>
    (fs.readdirSync(path.join(ROOT, dir), { recursive: true }) as string[])
      .map((file) => `${dir}/${file.replace(/\\/g, '/')}`)
      .filter((file) => /\.tsx?$/.test(file) && !/__tests__|\.test\./.test(file))
  ),
];

// CSS named colours, without gold, which is also an accent name.
const CSS_NAMES = `
aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown
burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred
darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink
deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite
goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender
lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray
lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey
lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid
mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue
mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod
palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple
red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue
slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
whitesmoke yellow yellowgreen
`;
const NAMED_COLOUR = new RegExp(`['"](${CSS_NAMES.trim().split(/\s+/).join('|')})['"]`, 'i');

const FORBIDDEN: [string, RegExp][] = [
  ['a static palette import', /(import|export)\s*(type\s*)?\{[^}]*\b(Colors|LightColors|DarkColors)\b[^}]*\}\s*from\s*['"][^'"]*theme[^'"]*['"]/],
  ['namespace or require access to the tokens', /(\*\s*as\s+\w+\s+from|require\()\s*\(?['"][^'"]*theme\/tokens/],
  ['a hex colour', /['"`]#[0-9a-fA-F]{3,8}['"`]/],
  ['an rgb or hsl colour', /\b(rgb|hsl)a?\(/i],
  ['a named colour', NAMED_COLOUR],
];

it('finds the app sources', () => {
  expect(FILES).toEqual(
    expect.arrayContaining(['src/screens/DashboardScreen.tsx', 'src/components/Card.tsx', 'src/navigation/AppNavigator.tsx'])
  );
});

it.each(['darkgray', 'ivory'])('knows %s as a named colour', (name) => {
  expect(`color: '${name}'`).toMatch(NAMED_COLOUR);
});

describe.each(FILES)('%s', (file) => {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8');

  it.each(FORBIDDEN)('has no %s', (_, pattern) => {
    expect(source.match(pattern)?.[0]).toBeUndefined();
  });
});
