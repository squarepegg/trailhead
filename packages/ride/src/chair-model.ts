import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type XYZ = readonly [number, number, number];
const graphite = 0x283239, cast = 0x49565a, alloy = 0x99a8a8, rubber = 0x20292e;
const enamel = 0xbe4e22, lip = 0xe87d39, shadow = 0x86351f, reflector = 0xffd190;
const seats = [-.69, 0, .69] as const;

// An indexed, rounded-rectangle mould, with separate normals for the face, bevel and wall.
function mould([width, height, depth]: XYZ, radius: number, bevel: number) {
  const positions: number[] = [], indices: number[] = [];
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
  const steps = radius < .08 ? 1 : 2;
  const sides = corners.length * (steps + 1);
  function ring(z: number, inset: number) {
    for (const [quadrant, [x, y]] of corners.entries()) {
      for (let i = 0; i <= steps; i++) {
        const angle = (quadrant + i / steps) * Math.PI / 2;
        positions.push(x * (width * .5 - radius) + Math.cos(angle) * (radius - inset),
          y * (height * .5 - radius) + Math.sin(angle) * (radius - inset), z);
      }
    }
  }
  const face = depth * .5, wall = face - bevel;
  ring(-face, bevel);
  ring(face, bevel);
  for (let i = 1; i < sides - 1; i++) indices.push(0, i + 1, i, sides, sides + i, sides + i + 1);
  function wrap(z0: number, z1: number, inset0: number, inset1: number) {
    const start = positions.length / 3;
    ring(z0, inset0);
    ring(z1, inset1);
    for (let i = 0; i < sides; i++) {
      const a = start + i, b = start + (i + 1) % sides;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  wrap(-face, -wall, bevel, 0);
  wrap(-wall, wall, 0, 0);
  wrap(wall, face, 0, bevel);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Cable grip at the origin, seat facing −Z. Empty and loaded chairs share the same hardware. */
export function chairCarrier(occupied = false): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const tint = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  function add(geometry: THREE.BufferGeometry, color: number) {
    geometry.deleteAttribute('uv');
    tint.setHex(color);
    const rgb = new Float32Array(geometry.getAttribute('position').count * 3);
    for (let i = 0; i < rgb.length; i += 3) {
      rgb[i] = tint.r;
      rgb[i + 1] = tint.g;
      rgb[i + 2] = tint.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    parts.push(geometry);
  }
  function panel(p: XYZ, size: XYZ, radius: number, bevel: number, color: number, tilt = 0) {
    add(mould(size, radius, bevel).rotateX(tilt).translate(...p), color);
  }
  function pin(a: XYZ, b: XYZ, radius: number, color: number, tip = radius, sides = 8) {
    const center = new THREE.Vector3(...a), axis = new THREE.Vector3(...b).sub(center);
    center.addScaledVector(axis, .5);
    add(new THREE.CylinderGeometry(tip, radius, axis.length(), sides)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()))
      .translate(center.x, center.y, center.z), color);
  }
  function tube(points: XYZ[], radius: number, color: number, segments: number, sides = 8) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    add(new THREE.TubeGeometry(curve, segments, radius, sides), color);
  }

  // The rope runs through spigots on either side of the jaw. The offset spring barrel and
  // trip lever sit above the hanger's transverse swing pin, rather than on the cable itself.
  pin([0, 0, -.36], [0, 0, .36], .072, alloy, .072, 10);
  panel([0, -.036, -.06], [.25, .19, .40], .04, .024, graphite);
  pin([.09, .04, -.04], [.09, .04, .28], .076, cast, .058);
  pin([.09, .04, .26], [.09, .04, .33], .061, alloy, .048);
  pin([-.10, -.052, -.20], [-.23, .052, -.23], .029, alloy, .032);
  pin([-.28, .052, -.23], [-.20, .052, -.23], .053, rubber, .053, 10);
  pin([-.16, -.15, .031], [.16, -.15, .031], .077, alloy, .077, 10);
  tube([[0, -.15, .03], [0, -.34, .08], [0, -.58, .24], [0, -.82, .39],
    [0, -1.10, .44], [0, -1.40, .44]], .072, graphite, 10);
  panel([0, -1.32, .474], [.28, .24, .14], .054, .025, cast);
  pin([-.16, -1.37, .438], [.16, -1.37, .438], .059, alloy);

  // Single continuous sling: flared shoulders outside the back shell, then rolled under the pan.
  tube([[-.78, -2.24, .06], [-1.02, -2.20, .21], [-1.09, -1.98, .36], [-1.07, -1.53, .39],
    [-.92, -1.36, .44], [-.65, -1.33, .44], [0, -1.36, .44], [.65, -1.33, .44],
    [.92, -1.36, .44], [1.07, -1.53, .39], [1.09, -1.98, .36], [1.02, -2.20, .21],
    [.78, -2.24, .06]], .054, graphite, 25, 7);
  pin([-.95, -2.23, .065], [.95, -2.23, .065], .055, graphite);

  // Powder-coated skins roll around a dark lower carrier and a thinner, brighter perimeter lip.
  const horizontal = -Math.PI / 2, recline = .21;
  panel([0, -2.176, .009], [2.20, .79, .165], .132, .055, shadow, horizontal);
  panel([0, -2.127, -.006], [2.23, .80, .104], .119, .035, enamel, horizontal);
  panel([0, -2.133, -.364], [2.04, .068, .095], .031, .015, lip);
  panel([0, -1.774, .341], [2.18, .718, .174], .145, .047, enamel, recline);
  panel([0, -1.749, .288], [2.15, .693, .138], .135, .043, lip, recline);
  panel([0, -1.761, .234], [2.04, .593, .106], .107, .035, shadow, recline);
  // Rear service stripe and reflectors stay legible to the downhill-facing camera.
  panel([0, -1.808, .430], [1.92, .105, .025], .044, .009, shadow, recline);
  for (const x of [-.84, .84]) {
    panel([x, -1.805, .445], [.21, .054, .026], .023, .009, reflector, recline);
  }
  panel([0, -1.804, .444], [.146, .060, .025], .024, .009, cast, recline);
  for (const x of seats) {
    panel([x, -2.087, -.041], [.65, .63, .115], .094, .040, 0x303d41, horizontal);
    panel([x, -1.761, .163], [.65, .547, .102], .095, .036, 0x39474a, recline);
  }

  // Pivot covers, one rounded restraint, and three independent rubber-faced footrests.
  for (const side of [-1, 1]) {
    pin([side * 1.025, -1.622, .334], [side * 1.174, -1.622, .334], .097, cast, .084, 10);
    pin([side * 1.166, -1.622, .334], [side * 1.184, -1.622, .334], .044, alloy);
  }
  tube([[-1.09, -1.622, .334], [-1.09, -1.64, .093], [-1.076, -1.71, -.46],
    [-.98, -1.738, -.615], [-.79, -1.742, -.653], [0, -1.742, -.653], [.79, -1.742, -.653],
    [.98, -1.738, -.615], [1.076, -1.71, -.46], [1.09, -1.64, .093], [1.09, -1.622, .334]],
    .043, alloy, 18, 7);
  for (const x of seats) {
    pin([x - .265, -1.742, -.653], [x + .265, -1.742, -.653], .058, rubber);
    tube([[x, -1.745, -.648], [x, -2.05, -.76], [x, -2.58, -.78], [x, -2.81, -.70]], .027, cast, 7, 6);
    pin([x - .245, -2.81, -.70], [x + .245, -2.81, -.70], .031, alloy);
    for (const side of [-1, 1]) {
      add(new THREE.BoxGeometry(.19, .050, .175).translate(x + side * .145, -2.793, -.693), rubber);
    }
  }

  if (occupied) {
    // The outboard seat leaves the helmet clear of the hanger in a rear three-quarter view.
    const x = seats[2], jersey = 0xf2663d, sleeves = 0xc44731, trousers = 0x213a3e;
    const shell = 0xffdf9c, peak = 0xe6b66b, teal = 0x308d85;
    function oval(p: XYZ, scale: XYZ, color: number, tilt = 0, sides = 10) {
      add(new THREE.SphereGeometry(1, sides, 4).scale(...scale).rotateX(tilt).translate(...p), color);
    }

    oval([x, -2.004, .006], [.211, .116, .179], trousers);
    oval([x, -1.747, .004], [.231, .301, .156], jersey, .16, 12);
    panel([x, -1.664, .141], [.234, .096, .044], .031, .016, 0xffd58e, .16);
    pin([x, -1.54, .031], [x, -1.452, .017], .091, 0xfaaf72, .078);
    for (const side of [-1, 1]) {
      const hip: XYZ = [x + side * .112, -1.985, .037];
      const knee: XYZ = [x + side * .155, -2.060, -.375];
      const ankle: XYZ = [x + side * .154, -2.661, -.612];
      pin(hip, knee, .109, trousers, .089);
      oval(knee, [.092, .098, .103], trousers, 0, 8);
      pin(knee, ankle, .087, 0x294348, .062);
      pin([x + side * .154, -2.585, -.584], ankle, .066, teal, .063);
      panel([x + side * .154, -2.708, -.683], [.162, .120, .31], .053, .033, graphite);
      panel([x + side * .154, -2.752, -.696], [.164, .047, .316], .021, .015, 0x141d20);

      const shoulder: XYZ = [x + side * .192, -1.566, .027];
      const elbow: XYZ = [x + side * .245, -1.817, -.235];
      const wrist: XYZ = [x + side * .190, -1.735, -.571];
      pin(shoulder, elbow, .088, sleeves, .066);
      oval(shoulder, [.090, .101, .094], jersey, 0, 8);
      oval(elbow, [.067, .066, .067], sleeves, 0, 8);
      pin(elbow, wrist, .068, jersey, .047);
      pin([x + side * .194, -1.744, -.534], wrist, .052, teal, .051);
      oval([x + side * .185, -1.727, -.627], [.061, .050, .083], graphite, -.15, 8);
    }
    // The lip, tinted lens and arched chin rail make a full-face bike helmet read in silhouette.
    oval([x, -1.307, -.008], [.177, .167, .203], shell, -.08, 12);
    panel([x, -1.251, -.179], [.297, .073, .170], .031, .022, peak, -.18);
    panel([x, -1.326, -.177], [.309, .107, .107], .047, .025, graphite, -.07);
    panel([x, -1.325, -.227], [.250, .074, .039], .032, .013, 0x86b6ae, -.07);
    tube([[x - .149, -1.336, -.076], [x - .131, -1.420, -.172], [x - .069, -1.453, -.216],
      [x + .069, -1.453, -.216], [x + .131, -1.420, -.172], [x + .149, -1.336, -.076]], .029, shell, 9, 6);
    for (const side of [-1, 1]) {
      panel([x + side * .054, -1.317, .181], [.059, .025, .018], .011, .006, cast, .12);
    }
  }

  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .73, metalness: .12,
  }));
}
