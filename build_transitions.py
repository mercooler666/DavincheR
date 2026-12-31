"""Генерирует Fusion-переходы SpeedFX (.setting) в templates/Edit/Transitions/SpeedFX."""
from pathlib import Path

OUT = Path(__file__).parent / "templates" / "Edit" / "Transitions" / "SpeedFX"


def val(v):
    return f"Input {{ Value = {v}, }}"


def fuid(v):
    return val(f'FuID {{ "{v}" }}')


def expr(e):
    return f'Input {{ Expression = "{e}", }}'


def link(op, out="Output"):
    return f'Input {{ SourceOp = "{op}", Source = "{out}", }}'


def tool(name, kind, inputs):
    body = "".join(f"\t\t\t\t\t\t{k} = {v},\n" for k, v in inputs.items())
    return f"\t\t\t\t{name} = {kind} {{\n\t\t\t\t\tInputs = {{\n{body}\t\t\t\t\t}},\n\t\t\t\t}},\n"


def curve(name, ease_in=None, ease_out=None, scale=1, offset=0, mirror=False):
    """Anim Curves: подстраивается под длительность перехода."""
    inputs = {"Source": fuid("Transition"), "Curve": fuid("Easing")}
    if ease_in:
        inputs["EaseIn"] = fuid(ease_in)
    if ease_out:
        inputs["EaseOut"] = fuid(ease_out)
    inputs.update({"Scale": val(scale), "Offset": val(offset), "Lookup": link(name + "Lookup", "Value")})
    if mirror:
        inputs["Mirror"] = val(1)
    lookup = (f"\t\t\t\t{name}Lookup = LUTBezier {{\n\t\t\t\t\tKeyColorSplines = {{ [0] = {{\n"
              "\t\t\t\t\t\t[0] = { 0, RH = { 0.333333, 0.333333 }, Flags = { Linear = true } },\n"
              "\t\t\t\t\t\t[1] = { 1, LH = { 0.666667, 0.666667 }, Flags = { Linear = true } }\n"
              "\t\t\t\t\t} },\n\t\t\t\t},\n")
    return tool(name, "LUTLookup", inputs) + lookup


def bump(name, scale, offset=0):
    """0 -> пик на склейке -> 0."""
    return curve(name, ease_in="Cubic", scale=scale, offset=offset, mirror=True)


def shape(name, points, scale=1, offset=0):
    """Anim Curves with a hand-drawn shape: points are (time, value) pairs in 0..1."""
    keys = []
    for i, (t, v) in enumerate(points):
        parts = [f"{v}"]
        if i:
            pt, pv = points[i - 1]
            parts.append(f"LH = {{ {t - (t - pt) / 3:.6f}, {v - (v - pv) / 3:.6f} }}")
        if i < len(points) - 1:
            nt, nv = points[i + 1]
            parts.append(f"RH = {{ {t + (nt - t) / 3:.6f}, {v + (nv - v) / 3:.6f} }}")
        keys.append(f"[{t}] = {{ {', '.join(parts)}, Flags = {{ Linear = true }} }}")
    lut = tool(name, "LUTLookup", {
        "Source": fuid("Transition"), "Curve": fuid("Custom"), "Scale": val(scale),
        "Offset": val(offset), "Lookup": link(name + "Lookup", "Value"),
    })
    return lut + (f"\t\t\t\t{name}Lookup = LUTBezier {{\n\t\t\t\t\tKeyColorSplines = {{ [0] = {{ "
                  f"{', '.join(keys)} }} }},\n\t\t\t\t}},\n")


def xy(name, x, y):
    """Point modifier; x and y are inputs (a constant or a link to a curve)."""
    return tool(name, "XYPath", {"X": x, "Y": y})


def transition(name, tools, last, exposed):
    """Склейка A->B в середине, дальше цепочка эффектов. exposed: (узел, вход, подпись)."""
    group = name.replace(" ", "")
    cut = shape("Cut", [(0, 0), (0.48, 0), (0.52, 1), (1, 1)]) + tool("Switch", "Dissolve", {"Mix": link("Cut", "Value")})
    controls = "".join(
        f'\t\t\t\tInput{i} = InstanceInput {{ SourceOp = "{op}", Source = "{src}", Name = "{label}", }},\n'
        for i, (op, src, label) in enumerate(exposed, 1))
    text = f"""{{
	Tools = ordered() {{
		{group} = GroupOperator {{
			Inputs = ordered() {{
				MainInput1 = InstanceInput {{ SourceOp = "Switch", Source = "Background", }},
				MainInput2 = InstanceInput {{ SourceOp = "Switch", Source = "Foreground", }},
{controls}			}},
			Outputs = {{
				MainOutput1 = InstanceOutput {{ SourceOp = "{last}", Source = "Output", }},
			}},
			Tools = ordered() {{
{cut}{tools}			}},
		}},
	}},
	ActiveTool = "{group}",
}}
"""
    (OUT / f"SFX {name}.setting").write_text(text, encoding="utf-8")


def whip(name, x, y, angle):
    moving = "MoveX" if x else "MoveY"
    tools = curve(moving, "Expo", "Expo", scale=x or y, offset=0.5) + xy(
        "Path",
        link("MoveX", "Value") if x else val(0.5),
        link("MoveY", "Value") if y else val(0.5),
    ) + tool("Pan", "Transform", {
        "Center": link("Path", "Value"),
        "Edges": val(1),  # wrap: one full turn brings the frame back
        "Input": link("Switch"),
    }) + bump("Smear", 0.25) + tool("Blur", "DirectionalBlur", {
        "Angle": val(angle), "Length": link("Smear", "Value"), "Input": link("Pan"),
    })
    transition(name, tools, "Blur", [("Smear", "Scale", "Blur")])


def zoom(name, peak, blur):
    tools = bump("Punch", peak, 1) + tool("Zoom", "Transform", {
        "Size": link("Punch", "Value"), "Edges": val(3), "Input": link("Switch"),
    }) + bump("Amount", blur) + tool("Blur", "ofx.com.blackmagicdesign.resolvefx.ZoomBlur", {
        "Source": link("Zoom"),
        "zoomAmount": link("Amount", "Value"),
        "BorderType": fuid("BORDER_TYPE_REFLECT"),
    })
    transition(name, tools, "Blur", [("Punch", "Scale", "Zoom"), ("Amount", "Scale", "Blur")])


def spin():
    tools = curve("Turn", "Expo", "Expo", scale=360) + bump("Punch", 0.8, 1) + tool("Spin", "Transform", {
        "Angle": link("Turn", "Value"), "Size": link("Punch", "Value"), "Edges": val(3),
        "MotionBlur": val(1), "Quality": val(8), "ShutterAngle": val(270), "Input": link("Switch"),
    })
    transition("Spin Zoom", tools, "Spin", [("Punch", "Scale", "Zoom"), ("Spin", "ShutterAngle", "Motion Blur")])


def camera_shake(name, source):
    return bump("Power", 1) + tool(name, "CameraShake", {
        "OverallStrength": link("Power", "Value"), "XDeviation": val(0.12), "YDeviation": val(0.12),
        "RotationDeviation": val(0.08), "Speed": val(0.9), "Randomness": val(0.9),
        "Edges": val(3), "Input": link(source),
    })


def flash_shake():
    tools = camera_shake("Move", "Switch") + bump("Light", 2.5, 1) + tool("Flash", "BrightnessContrast", {
        "Gain": link("Light", "Value"), "Input": link("Move"),
    })
    transition("Flash Shake", tools, "Flash", [("Light", "Scale", "Flash"), ("Power", "Scale", "Shake")])


def rgb_hit():
    tools = bump("Right", 0.04, 0.5) + bump("Left", -0.04, 0.5) + bump("Punch", 0.3, 1) + tool("Zoom", "Transform", {
        "Size": link("Punch", "Value"), "Edges": val(3), "Input": link("Switch"),
    })
    for name, curve_name in (("ShiftR", "Right"), ("ShiftB", "Left")):
        tools += xy(name + "Path", link(curve_name, "Value"), val(0.5)) + tool(name, "Transform", {
            "Center": link(name + "Path", "Value"), "Edges": val(3), "Input": link("Zoom"),
        })
    # ChannelBoolean: 0 = red from Foreground, 2 = blue from Foreground, 4 = keep
    tools += tool("Red", "ChannelBoolean", {
        "ToRed": val(0), "ToGreen": val(4), "ToBlue": val(4), "ToAlpha": val(4),
        "Background": link("Zoom"), "Foreground": link("ShiftR"),
    }) + tool("Blue", "ChannelBoolean", {
        "ToRed": val(4), "ToGreen": val(4), "ToBlue": val(2), "ToAlpha": val(4),
        "Background": link("Red"), "Foreground": link("ShiftB"),
    })
    transition("RGB Hit", tools, "Blue", [("Punch", "Scale", "Zoom")])


def zoom_through(name, points):
    """Outgoing clip flies one way, incoming arrives from the other. Size = 0.5 + 2.5 * curve."""
    tools = shape("Move", points, scale=2.5, offset=0.5) + tool("Zoom", "Transform", {
        "Size": link("Move", "Value"), "Edges": val(3), "Input": link("Switch"),
    }) + bump("Amount", 0.5) + tool("Blur", "ofx.com.blackmagicdesign.resolvefx.ZoomBlur", {
        "Source": link("Zoom"), "zoomAmount": link("Amount", "Value"),
        "BorderType": fuid("BORDER_TYPE_REFLECT"),
    })
    transition(name, tools, "Blur", [("Amount", "Scale", "Blur")])


def shake_zoom():
    tools = bump("Punch", 0.6, 1) + tool("Zoom", "Transform", {
        "Size": link("Punch", "Value"), "Edges": val(3), "Input": link("Switch"),
    }) + camera_shake("Move", "Zoom")
    transition("Shake Zoom", tools, "Move", [("Punch", "Scale", "Zoom"), ("Power", "Scale", "Shake")])


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    whip("Whip Left", -1, 0, 0)
    whip("Whip Right", 1, 0, 0)
    whip("Whip Up", 0, 1, 90)
    whip("Whip Down", 0, -1, 90)
    zoom("Punch Zoom", 0.9, 0.15)
    zoom("Blur Zoom", 0.25, 0.8)
    spin()
    flash_shake()
    rgb_hit()
    zoom_through("Zoom Through", [(0, 0.2), (0.3, 0.3), (0.48, 1), (0.52, 0), (0.7, 0.16), (1, 0.2)])
    zoom_through("Zoom Pull", [(0, 0.2), (0.3, 0.16), (0.48, 0), (0.52, 1), (0.7, 0.3), (1, 0.2)])
    shake_zoom()
    print(len(list(OUT.glob("*.setting"))), "transitions")
