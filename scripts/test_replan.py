"""Exercise the installed, controller-free Panda planner after sourcing the workspace."""
import json
import math
from pathlib import Path
import subprocess
import sys
import unittest

program = Path.home() / 'MoveIt/install/panda_replan/lib/panda_replan/scene_planner'


def hand(angle):
    return [.30701957 * math.cos(angle), .30701957 * math.sin(angle), .590269558]


start = [0., -.785, 0., -2.356, 0., 1.571, .785]
example = dict(start=start, seed=[1.25] + start[1:], box=hand(.625), size=.065,
               target=hand(1.25), xyzw=[math.cos(.625199), math.sin(.625199), 0., 0.],
               enabled=True)


class Replanning(unittest.TestCase):
    def test_repeated_scenes(self):
        if not program.is_file() and __name__ != '__main__':
            self.skipTest('Build panda_replan in the local MoveIt workspace first')
        # Keep the process alive across edits to detect stale paths and leftover boxes.
        scenes = [example, dict(example, box=hand(0)), dict(example, box=hand(1.25)),
                  dict(example, enabled=False), dict(example, target=[0., 0., 1.3]),
                  dict(example, size=-1.), example]
        payload = ''.join(json.dumps(s) + '\n' for s in scenes)
        result = subprocess.run([program], input=payload, text=True, capture_output=True,
                                check=True, timeout=15)
        rows = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual([r['status'] for r in rows],
                         ['ok', 'start', 'goal', 'ok', 'ik', 'error', 'ok'])
        for i, row in enumerate(rows):
            if row['status'] != 'ok':
                self.assertNotIn('q', row)
                self.assertNotIn('t', row)
                continue
            self.assertEqual(row['engine'], 'MoveIt')
            self.assertEqual(row['blocked'], i != 3)
            self.assertEqual('contact' in row, i != 3)
            self.assertGreaterEqual(row['checks'], len(row['q']))
            self.assertEqual(len(row['q']), len(row['t']))
            self.assertEqual(sorted(row['t']), row['t'])
            self.assertGreater(row['t'][-1], 0.)
            self.assertLess(math.dist(row['q'][0], start), .001)
            self.assertLess(math.dist(row['q'][-1], row['goal']), .001)


if __name__ == '__main__':
    if len(sys.argv) > 1 and not sys.argv[1].startswith('-'):
        program = Path(sys.argv.pop(1)).resolve()
    unittest.main()
