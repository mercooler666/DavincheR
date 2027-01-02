# DavincheR

Панель для **DaVinci Resolve Studio** под вертикальные эдиты: кривая скорости, монтаж под бит, метки по битам, зумы и переходы, эффекты для Inspector, цвет по референсу, DLSS 5 NR.

A workflow panel for DaVinci Resolve Studio: speed curves, beat-synced editing, transitions, Inspector effects, colour matching.

## Установка (Windows)

Нужна **DaVinci Resolve Studio** (в бесплатной версии панели Workflow Integration не работают). Проверено на Resolve Studio 21.1.1.

1. [Скачать ZIP](https://github.com/mercooler666/DavincheR/archive/refs/heads/main.zip) и распаковать.
2. Закрыть DaVinci. В PowerShell из распакованной папки:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1
```

Если пишет «отказано в доступе», запустить PowerShell от имени администратора.

3. Открыть DaVinci: **Workspace → Workflow Integrations → DavincheR**.

Удаление: та же команда с `-Uninstall`.

**Mac:** `sudo sh install.sh`. На Mac не проверялось.

## Обновление

Если вышла новая версия, в шапке панели появляется кнопка **Update now**. Галочка **auto** обновляет сама при открытии панели. Потом закрыть и открыть панель; если менялись эффекты или переходы, перезапустить DaVinci.

Автообновление скачивает и запускает код из этого репозитория. Если не хочется, не включайте галочку.

## Что внутри

- **Speed**: кривая скорости как в CapCut, плейхед и точки на графике, пресеты.
- **Auto Edit**: нарезка под бит.
- **Beats**: анализ по частотам и метки на таймлайне.
- **Motion Blur, Depth**: нужны эффекты Resolve Studio; для RSMB и REZup нужны плагины RevisionFX.
- **Color**: PowerGrade по картинке или кадру, пресет Teal and Orange.
- **Enhancer**: DLSS 5 NR через стороннюю программу [Visual Enhancer](https://github.com/Merserk/dlss5-visual-enhancer) (ставится отдельно, нужна видеокарта NVIDIA).
- Эффекты и переходы в библиотеке Resolve лежат в папках **DavincheR**.

## 1.13.1

Black and white looks are fully black and white at any strength. Avengers is stronger.

## 1.13.0

Color tab, **Film looks**: Transformers, Matrix, John Wick, Avengers, Interstellar, Tarantino, VHS Desert Storm (American TV of 1991), VHS Phonk, and black and white in the manner of Sin City, The Lighthouse and Schindler's List. **Preview on my shot** shows all of them on the clip under the playhead. They are looks inspired by the films, not copies of their grades. The VHS looks also add tape noise, ghosting and colour bleed with Resolve's Analog Damage (Studio).

## 1.12.1

**Realism** is stronger and easier to see: camera contrast, more restrained colours, and the slider now starts at 100. Lower it if a shot needs less.

## 1.12.0

Color tab, **Realism**: makes game footage (DCS, War Thunder and others) look like camera footage. It reads frames of the clip under the playhead and builds a grade for that shot: highlights roll off softly, blacks are never dead, neon greens turn olive, loud blues and saturated colours calm down. **Preview** shows original and result side by side before anything changes. The grade is a new colour version, so the old one stays, and it is saved in the PowerGrade album "SpeedFX".

## 1.11.0

**Beats → On the beat.** Сначала Analyze, потом выделить видеоклипы (или поставить плейхед). **Flash + shake on hits**: вспышка и тряска на каждом ударе. **Speed ramp on hits**: ускорение на каждом ударе, длина клипа не меняется, звук не ретаймится. Заменяют прежние зум/тряску или кривую скорости клипа.

## Лицензия

Скачивать и пользоваться можно, в том числе в коммерческой работе. Изменять и распространять нельзя: см. [LICENSE](LICENSE).

Проект не связан с Blackmagic Design, NVIDIA, RevisionFX или автором Visual Enhancer.
