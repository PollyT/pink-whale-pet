# Character asset notice

The character animation frames under `web/assets/pet/` are derived from the
current "Whale-tail maid character assets" in
[QCYTSN/dsh-dafeiyu](https://github.com/QCYTSN/dsh-dafeiyu) 0.1.23. Those
frames were originally converted from the animation clips in
[PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet) at commit
`549fff2ea33c2acfb16612c76912c6137da4a758` under the MIT license.

For this plugin the clips `idle`, `thinking`, `working`, `waiting`, `success`
and `error` were selected. The cool hair, outfit and accent hues were remapped
to the initial pink palette, while skin stays untouched; the frames were then
re-encoded as animated WebP with static PNG stills. For the `thinking` clip,
the stretch of source frames 100–203 that floats multicolored orbs was omitted
before encoding; the pondering pose, question mark and return to idle remain.
In `working`, the green circular backgrounds behind the three tool icons were
recoloured to pink; the tool artwork itself keeps its original colours.
`web/assets/avatar.png`, `icon.png` and `docs/preview.svg` use or embed a
recolored frame from the same set. The underlying artwork remains subject to
the upstream MIT notice below.

The character is an unofficial, fan-made "大肥鱼" (Big Fat Fish / whale-maid)
personification and is not affiliated with or endorsed by DeepSeek. Only the
MIT-licensed animation set described above is included; legacy restricted
BigFish frames from dsh-dafeiyu are not included.

## Upstream MIT notices

Copyright (c) 2026 QCYTSN

Copyright (c) 2026 PC2005-cloud

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
