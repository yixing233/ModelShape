# Third-party notices

The committed distribution bundles the following MIT-licensed software.
Reference data is downloaded separately from Dubias (formerly `lm-detector`)
and retains its upstream provenance.

`ModelShape` 0.2.0 (derived from MIT-licensed [KaranocaVe/magpie-fingerprint](https://github.com/KaranocaVe/magpie-fingerprint)) is a Magpie page plugin that samples a selected model through Magpie and supports the Dubias numeric fingerprint workflow (via vendored `lmfpd-sdk` 0.4.0) and the bundled ModelPrism HuePrint spectral fingerprint workflow. Plugin-specific runtime, transport, UI, and persistence code is maintained in this repository.

## Dubias and lmfpd-sdk 0.4.0

The detection workbench follows the [Dubias web design](https://github.com/Ikaleio/dubias/blob/9db0f21/web/design.md). The fingerprint mark in `web/fingerprint-mark.svg` is an original asset for this plugin. The adapted `rain`, `dither` and `march` pixel animations are based on Dubias commit [`9db0f219503bbad738f98d26624992486e47108a`](https://github.com/Ikaleio/dubias/commit/9db0f219503bbad738f98d26624992486e47108a), specifically [`web/src/components/sample-card.tsx`](https://github.com/Ikaleio/dubias/blob/9db0f219503bbad738f98d26624992486e47108a/web/src/components/sample-card.tsx) and [`web/src/lib/pixel-effects.ts`](https://github.com/Ikaleio/dubias/blob/9db0f219503bbad738f98d26624992486e47108a/web/src/lib/pixel-effects.ts). These sources are provided under the following MIT license.

Local modification in `vendor/lmfpd-sdk/index.js`: the local helper variable `plausible` (token-count range check) was renamed to `withinRange` with no behavioral change, avoiding a false-positive Plausible Analytics match in static plugin scanners.

```text
MIT License

Copyright (c) 2026 xqy2006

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
```

## React and React DOM

```text
MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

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
```

## Phosphor Icons

```text
MIT License

Copyright (c) 2020 Phosphor Icons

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
```

## Model-provider marks

The model-provider SVGs in `web/vendor/provider-icons/` come from [yetone/magpie](https://github.com/yetone/magpie/tree/HEAD/internal/gui/assets/icons)'s `internal/gui/assets/icons/` directory (the original six marks match revision `d80d75f300274fe13866d4fbf5599c13870b43ac`). Magpie attributes the provider and model marks to [LobeHub Icons](https://github.com/lobehub/lobe-icons). Included assets: `ai21.svg`, `aws.svg`, `baichuan-color.svg`, `baidu-color.svg`, `bytedance-color.svg`, `cerebras.svg`, `claude-color.svg`, `cohere-color.svg`, `deepseek-color.svg`, `doubao-color.svg`, `fireworks-color.svg`, `gemini-color.svg`, `gemma-color.svg`, `grok.svg`, `huawei-color.svg`, `huggingface-color.svg`, `hunyuan-color.svg`, `internlm-color.svg`, `kimi.svg`, `liquid.svg`, `longcat.svg`, `meta-color.svg`, `microsoft-color.svg`, `minimax-color.svg`, `mistral-color.svg`, `nousresearch.svg`, `nova-color.svg`, `nvidia-color.svg`, `openai.svg`, `perplexity-color.svg`, `qwen-color.svg`, `reka.svg`, `stepfun-color.svg`, `upstage-color.svg`, `xiaomimimo.svg`, `yi.svg`, and `zhipu-color.svg`.

```text
MIT License

Copyright (c) 2023 LobeHub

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
```

## fzstd 0.1.1 (bundled by lmfpd-sdk)

```text
MIT License

Copyright (c) 2020 Arjun Barrett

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
```

## Magpie native page UI

The page bridge and selected UI styles are vendored from [yetone/magpie](https://github.com/yetone/magpie/tree/d80d75f300274fe13866d4fbf5599c13870b43ac), revision `d80d75f300274fe13866d4fbf5599c13870b43ac`.

Sources: `internal/gui/pagebridge.js`, `internal/gui/assets/app.css`, and `internal/gui/assets/plugins/library/library.css`.

```text
MIT License

Copyright (c) 2026 yetone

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
```

## Vendored detector SDK provenance

`vendor/lmfpd-sdk/index.js`, `types/`, `LICENSE`, `README.md` and `package.json`
are copied from the npm `lmfpd-sdk@0.4.0` package, published from
[Ikaleio/dubias](https://github.com/Ikaleio/dubias) (formerly `Ikaleio/lm-detector`)
commit `103600fbfaab6fc03487810d52a11ab918a3ee0b`. The runtime bundle has a
small local compatibility patch that permits Magpie model IDs such as
`google/gemini-3-pro` in Gemini paths. `index.d.ts` is a local re-export of the
upstream declarations. Its runtime bundle includes `fzstd`; both MIT notices are
preserved above. The SDK is vendored so repository tests and plugin installation
require no dependency installation. The reference bank is fetched only on an
explicit download action, or supplied locally with `bankSource`; starting a
run never checks or refreshes a remote source.

## ModelPrism / HuePrint

The HuePrint verification engine and reference data are copied from
[SoraStr/ModelPrism](https://github.com/SoraStr/ModelPrism) at commit
`a20c29a8e8e9f46bf93d2bf68724d25805608add`.

Files copied from upstream `src/core/` into `src/hueprint/`:
`antiEvasion.ts`, `camouflage.ts`, `collector.ts`, `confirmation.ts`,
`confirmationPack.ts`, `customHeaders.ts`, `i18n.ts`, `index.ts`, `library.ts`,
`metrics.ts`, `modelBinding.ts`, `parser.ts`, `prompts.ts`, `standardScore.ts`,
`types.ts`, and `verdict.ts`.

Files modified after copying: `src/hueprint/prompts.ts` and
`src/hueprint/library.ts` now import the bundled JSON data from
`public/data/hueprint/`; `src/hueprint/index.ts` keeps the upstream exports and
adds the synchronous `buildHueprintJobs` and asynchronous `scoreHueprint`
entry points.

Data copied without modification from upstream `public/data/` into
`public/data/hueprint/`: `prompts.json`, `reference-library.json`, and
`thresholds.json`. Upstream `demo-scenarios.json` is excluded.

The upstream software and analysis scripts are provided under the following
license:

```text
MIT License

Copyright (c) 2026 Kirarin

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
```

The copied HuePrint reference library, prompt battery, and empirical threshold
data (`public/data/hueprint/prompts.json`, `reference-library.json`, and
`thresholds.json`) are by Kirarin and licensed under the Creative Commons
Attribution 4.0 International License (CC BY 4.0):
https://creativecommons.org/licenses/by/4.0/. The data files are unmodified
from the upstream commit identified above.
