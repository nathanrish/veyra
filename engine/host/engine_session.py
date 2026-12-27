"""Runs the page's scripts inside the engine. Called by bwRun in bw_api.cc."""

import contextlib
import io
import json
import traceback

import bpy


def run(source):
    """Runs a script. What it stores in `result` goes back to the page."""
    names = {"__name__": "__main__", "bpy": bpy, "result": None}
    printed = io.StringIO()
    try:
        with contextlib.redirect_stdout(printed):
            exec(compile(source, "<edit>", "exec"), names)
        answer = {"result": names["result"], "printed": printed.getvalue()}
        return json.dumps(answer)
    except BaseException as problem:  # A script may also call exit().
        return json.dumps(
            {"error": f"{type(problem).__name__}: {problem}", "trace": traceback.format_exc(), "printed": printed.getvalue()}
        )
