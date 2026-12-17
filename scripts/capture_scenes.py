"""Extract the viewer payloads from a complete, separately executed course."""
import json
from pathlib import Path
import sys
from urllib.parse import unquote

# The viewer reads positions and timestamps only. Discard unused ROS fields.
unused = {"header", "velocities", "accelerations", "effort", "subframe_poses",
          "subframe_names", "meshes", "mesh_poses", "planes", "plane_poses", "type"}


def compact(obj):
    if isinstance(obj, list):
        return [compact(v) for v in obj]
    if isinstance(obj, dict):
        return {k: compact(v) for k, v in obj.items() if k not in unused}
    return obj


def capture(directory):
    scenes = {}
    for f in sorted(directory.glob("[0-9][0-9]-*.ipynb")):
        book = json.loads(f.read_text(encoding="utf8"))
        models = book["metadata"]["widgets"]["application/vnd.jupyter.widget-state+json"]["state"]
        for cell in book["cells"]:
            mode = cell["metadata"].get("scene")
            if not mode:
                continue
            view = cell["outputs"][0]["data"]["application/vnd.jupyter.widget-view+json"]
            url = models[view["model_id"]]["state"]["scene"]
            prefix = "/files/panda-view.html#"
            if not url.startswith(prefix):
                raise ValueError(f"Unexpected widget source in {f}")
            data = json.loads(unquote(url[len(prefix):]))
            if data["mode"] != mode or mode in scenes:
                raise ValueError(f"Unexpected or duplicate scene {mode} in {f}")
            scenes[mode] = compact(data)
    lessons = Path(__file__).resolve().parents[1] / "lab-src" / "lessons.json"
    if scenes.keys() != json.loads(lessons.read_text(encoding="utf8")).keys():
        raise ValueError("Expected a complete run of the course")
    return scenes


if __name__ == "__main__":
    scenes = capture(Path(sys.argv[1]))
    content = json.dumps(scenes, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    Path(sys.argv[2]).write_text(content + "\n", encoding="utf8")
