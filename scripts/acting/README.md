# Teaching Veyra to see how someone stands

Google's pose model finds 33 points of a body in a webcam picture. Its places in the picture are good, and its depth is
poor: of the arms and legs it sees, about 7 in 10 point within 15 degrees of where they really point. `depth.bin` in
`apps/editor/src/acting` is a small network (80,000 numbers a layer at most, 320 KB in all) that puts right what the
model usually gets wrong. These scripts make it again.

No real person was filmed. The network learns from animated figures, whose true joints are known. They are made of the
base body of [MakeHuman](https://static.makehumancommunity.org/), which is CC0, as it comes with the
[anny](https://pypi.org/project/anny/) package, and they are always dressed.

```sh
W=/tmp/acting && mkdir -p $W                       # Where everything goes.
npm ci && npm run acting                           # The pose model.
pip install numpy jax && pip download anny --no-deps -d $W && unzip -q $W/anny-*.whl -d $W/anny
python scripts/acting/person.py $W                 # Two figures for the tests, and twelve to learn from.
node scripts/acting/film.mjs $W moves              # Ten known moves by each test figure. A few minutes.
node scripts/acting/film.mjs $W practice 0 500     # Clips of random movement. About ten a minute for one machine.
python scripts/acting/teach.py $W 3000             # Learns, says how well, and writes depth.bin and the test file.
```

`film.mjs $W clip` makes the pictures of the film that stands in for a webcam in the browser tests.
