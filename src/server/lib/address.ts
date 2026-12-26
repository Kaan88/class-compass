/**
 * The key every per-address limit counts under (D-357). IPv4: the address. IPv6: its /64 network, because one
 * phone or home line owns a whole /64 and could otherwise take a new address for every try. An IPv4 address
 * written as IPv6 (`::ffff:192.0.2.1`, what a dual-stack socket reports) stays that one IPv4 address.
 */
import { isIPv6 } from 'node:net';

export function addressKey(ip: string): string {
  const bare = ip.split('%', 1)[0]!.toLowerCase();
  if (!isIPv6(bare)) return ip;
  const dotted = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/u.exec(bare);
  const hex = (a: string, b: string) => ((Number(a) << 8) | Number(b)).toString(16);
  const text = dotted ? `${dotted[1]}${hex(dotted[2]!, dotted[3]!)}:${hex(dotted[4]!, dotted[5]!)}` : bare;
  const [head, tail] = text.split('::') as [string, string | undefined];
  const start = head ? head.split(':') : [];
  const end = tail ? tail.split(':') : [];
  const groups = (tail === undefined ? start : [...start, ...Array<string>(8 - start.length - end.length).fill('0'), ...end]).map((g) => Number.parseInt(g, 16));
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) return [groups[6]! >> 8, groups[6]! & 255, groups[7]! >> 8, groups[7]! & 255].join('.');
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(':')}::/64`;
}
