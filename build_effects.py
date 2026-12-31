"""Builds the SpeedFX clip effects for the Effects library; their sliders show in the Inspector."""
from pathlib import Path

from build_transitions import val, fuid, link, tool, curve, xy, expr

OUT = Path(__file__).parent / "templates" / "Edit" / "Effects" / "SpeedFX"
RFX, RV = "ofx.com.blackmagicdesign.resolvefx.", "ofx.com.revisionfx."


def animated(name, **kw):
    """Anim Curves that run over the length of the clip."""
    return curve(name, **kw).replace('FuID { "Transition" }', 'FuID { "Duration" }')


def effect(name, tools, first, port, last, controls):
    """first/port: the node and input that take the clip. controls: (node, input, label, default, min, max)."""
    group = "SFX" + name.replace(" ", "")
    rows = "".join(
        f'\t\t\t\tInput{i} = InstanceInput {{ SourceOp = "{op}", Source = "{src}", Name = "{label}", '
        + (f'DefaultX = {d[0]}, DefaultY = {d[1]}' if isinstance(d, tuple) else f'Default = {d}, MinScale = {lo}, MaxScale = {hi}')
        + ', },\n'
        for i, (op, src, label, d, lo, hi) in enumerate(controls, 1))
    text = f"""{{
	Tools = ordered() {{
		{group} = GroupOperator {{
			Inputs = ordered() {{
				MainInput1 = InstanceInput {{ SourceOp = "{first}", Source = "{port}", }},
{rows}			}},
			Outputs = {{
				MainOutput1 = InstanceOutput {{ SourceOp = "{last}", Source = "Output", }},
			}},
			Tools = ordered() {{
{tools}			}},
		}},
	}},
	ActiveTool = "{group}",
}}
"""
    (OUT / f"SFX {name}.setting").write_text(text, encoding="utf-8")


def with_sliders(text, sliders):
    """sliders: (id, label, default, min, max), added to the tool as its own controls."""
    rows = "".join(
        f'\t\t\t\t\t\t{key} = {{ LINKS_Name = "{label}", LINKID_DataType = "Number", INPID_InputControl = "SliderControl", '
        f'INP_Default = {d}, INP_MinScale = {lo}, INP_MaxScale = {hi}, }},\n' for key, label, d, lo, hi in sliders)
    values = "".join(f"\t\t\t\t\t\t{key} = {val(d)},\n" for key, _, d, _, _ in sliders)
    text = text.replace("Inputs = {\n", "Inputs = {\n" + values, 1)
    end = text.rindex("\t\t\t\t},")
    return text[:end] + "\t\t\t\t\tUserControls = ordered() {\n" + rows + "\t\t\t\t\t},\n" + text[end:]


def decay(node):
    """1 on the first frame of the clip, then fading; Length is the fade in frames."""
    return f"exp(-(time - comp.RenderStart) * 4 / {node}.Length)"


def hit(name, node, kind, inputs, port, amount):
    """An effect that strikes at the start of the clip: `port` = 1 + Amount * decay."""
    label, d, lo, hi = amount
    text = tool(node, kind, {**inputs, port: expr(f"1 + {node}.Amount * {decay(node)}")})
    effect(name, with_sliders(text, [("Amount", label, d, lo, hi), ("Length", "Length, frames", 24, 2, 180)]),
           node, "Input", node, [(node, "Amount", label, d, lo, hi), (node, "Length", "Length, frames", 24, 2, 180)])


def ofx(name, kind, defaults, controls):
    node = "Fx"
    effect(name, tool(node, kind, {k: val(v) for k, v in defaults.items()}), node, "Source", node,
           [(node, src, label, defaults[src], lo, hi) for src, label, lo, hi in controls])


def transform(extra):
    return tool("Move", "Transform", {"Edges": val(3), "MotionBlur": val(1), "Quality": val(4), "ShutterAngle": val(180), **extra})


def build():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, scale, offset, kw in (
            ("Zoom In", 0.35, 1, {"ease_in": "Sine", "ease_out": "Sine"}),
            ("Zoom Out", -0.35, 1.35, {"ease_in": "Sine", "ease_out": "Sine"})):
        effect(name, animated("Zoom", scale=scale, offset=offset, **kw) + transform({"Size": link("Zoom", "Value")}),
               "Move", "Input", "Move",
               [("Zoom", "Scale", "Amount", scale, -1, 1), ("Zoom", "Offset", "Base size", offset, 0.5, 2),
                ("Move", "ShutterAngle", "Motion blur", 180, 0, 360)])

    effect("Shake", tool("Move", "CameraShake", {
        "OverallStrength": val(1), "XDeviation": val(0.06), "YDeviation": val(0.06), "RotationDeviation": val(0.03),
        "Speed": val(0.8), "Randomness": val(0.9), "Edges": val(3)}), "Move", "Input", "Move",
        [("Move", "OverallStrength", "Strength", 1, 0, 2), ("Move", "XDeviation", "Horizontal", 0.06, 0, 0.3),
         ("Move", "YDeviation", "Vertical", 0.06, 0, 0.3), ("Move", "RotationDeviation", "Rotation", 0.03, 0, 0.3),
         ("Move", "Speed", "Speed", 0.8, 0, 2)])

    hit("Punch In", "Move", "Transform", {"Edges": val(3), "MotionBlur": val(1), "Quality": val(4), "ShutterAngle": val(180)},
        "Size", ("Amount", 0.35, 0, 1))
    hit("Flash", "Fx", "BrightnessContrast", {}, "Gain", ("Brightness", 3, 0, 6))

    # Red one way, blue the other; green stays.
    split = tool("Base", "Transform", {"Edges": val(3)})
    for node, x in (("Red", 0.508), ("Blue", 0.492)):
        split += tool(node + "Shift", "Transform", {"Center": "Input { Value = { %s, 0.5 }, }" % x, "Edges": val(3), "Input": link("Base")})
    split += tool("MixRed", "ChannelBoolean", {"ToRed": val(0), "ToGreen": val(4), "ToBlue": val(4), "ToAlpha": val(4),
                                              "Background": link("Base"), "Foreground": link("RedShift")})
    split += tool("MixBlue", "ChannelBoolean", {"ToRed": val(4), "ToGreen": val(4), "ToBlue": val(2), "ToAlpha": val(4),
                                               "Background": link("MixRed"), "Foreground": link("BlueShift")})
    text_controls = [("RedShift", "Center", "Red position", (0.508, 0.5), 0, 1),
                     ("BlueShift", "Center", "Blue position", (0.492, 0.5), 0, 1)]
    effect("RGB Split", split, "Base", "Input", "MixBlue", text_controls)

    ofx("Motion Blur RSMB", RV + "RSMB_Regular", {"MBAmount": 0.5, "MBSensitivity": 70, "UseGPU": 1},
        [("MBAmount", "Blur amount", -2, 2), ("MBSensitivity", "Sensitivity", 0, 100)])
    ofx("Depth of Field", RFX + "CineFocus",
        {"focusDistance": 0.5, "apertureFaster": 0.6, "focusExtendRange": 0.1, "highlightBoost": 0, "isFocusPeaking": 0},
        [("focusDistance", "Focus distance", 0, 1), ("apertureFaster", "Aperture", 0.1, 2.5),
         ("focusExtendRange", "Sharp range", 0, 1), ("highlightBoost", "Highlight boost", 0, 1),
         ("isFocusPeaking", "Show focus", 0, 1)])
    ofx("Sharpen", RFX + "UltraSharpen", {"sharpenStrength": 0.3}, [("sharpenStrength", "Strength", 0, 1)])
    ofx("Denoise", RFX + "NoiseReduction",
        {"temporalLumaThresh": 10, "temporalChromaThresh": 10, "spatialLumaThresh": 5, "spatialChromaThresh": 10},
        [("temporalLumaThresh", "Temporal luma", 0, 100), ("temporalChromaThresh", "Temporal chroma", 0, 100),
         ("spatialLumaThresh", "Spatial luma", 0, 100), ("spatialChromaThresh", "Spatial chroma", 0, 100)])
    return sorted(OUT.glob("*.setting"))


if __name__ == "__main__":
    print(len(build()), "effects")
