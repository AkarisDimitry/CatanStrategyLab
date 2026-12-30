"""Generate pastel figures and a game animation from actual recorded results."""

import json
from math import cos, pi, sin, sqrt
from pathlib import Path
from textwrap import fill

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.patches import Circle, Polygon
from matplotlib.colors import LinearSegmentedColormap
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public/examples"
MODELS = ROOT / "public/models"
BACKGROUND = "#19283e"
PANEL = "#24394f"
TEXT = "#edf3ff"
MUTED = "#adc4de"
GRID = "#56718a"
PALETTE = ["#a4e3cb", "#a9cdf4", "#c5b5ef", "#f8bbd7", "#f6d29e", "#b6e5a6", "#f4b19b", "#9edbea"]
RESOURCES = PALETTE[:4]
PLAYERS = ["#82e5d2", "#f3a8cb", "#a5bbff", "#f5c17d", "#b7e49a", "#d2aef8"]
POLICIES = ["random", "balanced", "builder", "merchant", "search", "mc", "neural", "hybrid"]
SHORT_NAMES = ["Random", "Balanced", "Builder", "Commerce", "MC search", "MC learned", "Neural", "Hybrid"]


def read(path):
    return json.loads(path.read_text())


def style():
    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10, "text.color": TEXT, "axes.facecolor": PANEL, "axes.labelcolor": TEXT, "axes.edgecolor": GRID, "axes.titleweight": "bold", "xtick.color": MUTED, "ytick.color": MUTED, "grid.color": GRID, "grid.alpha": 0.25, "axes.axisbelow": True, "figure.facecolor": BACKGROUND, "legend.facecolor": PANEL, "legend.edgecolor": GRID, "legend.labelcolor": TEXT})


def learning_dashboard():
    stages = [("Mixed self-play", MODELS / "training_self_play.json"), ("All-module league", MODELS / "training_league_modules.json"), ("Base-game league", MODELS / "training_league_base.json")]
    histories, offset = [], 0
    for name, path in stages:
        data = read(path)
        episodes = np.arange(offset + 1, offset + len(data["history"]) + 1)
        histories.append((name, episodes, data["history"], data["totalExperiences"]))
        offset += len(episodes)
    base, modules = (read(OUTPUT / name) for name in ("tournament_base.json", "tournament_modules.json"))
    base_rows={row["policy"]: row for row in base["standings"]}
    module_rows={row["policy"]: row for row in modules["standings"]}

    fig, axes = plt.subplots(2, 2, figsize=(15, 9.2), layout="constrained")
    fig.suptitle(f"Archipelago Strategy Lab | {offset:,} training games · {sum(row[3] for row in histories):,} decisions · {len(base['matches'])+len(modules['matches']):,} held-out matches", fontsize=20, fontweight="bold")
    a = axes[0, 0]
    for index, (name, episodes, rows, _) in enumerate(histories):
        losses = np.asarray([row["loss"] if row["loss"] is not None else np.nan for row in rows])
        a.plot(episodes, losses, color=PALETTE[index], label=name, linewidth=2)
        a.axvspan(episodes[0], episodes[-1], color=PALETTE[index], alpha=0.045)
    a.set(title="Observed neural regression loss", xlabel="Training episode across all phases", ylabel="Mean squared error")
    a.legend(fontsize=9)

    a = axes[0, 1]
    for index, (name, episodes, rows, _) in enumerate(histories):
        a.plot(episodes, [row["tableSize"] for row in rows], label=name, color=PALETTE[index], linewidth=2.4)
        a.fill_between(episodes,[row["tableSize"] for row in rows],alpha=0.08,color=PALETTE[index])
    table_size=histories[-1][2][-1]["tableSize"]
    a.scatter(offset,table_size,s=75,color=PALETTE[4],edgecolor=TEXT,zorder=5)
    a.set(title=f"Learned Monte Carlo value table · {table_size:,} states", xlabel="Training episode", ylabel="Distinct state-action estimates")
    a.legend(loc="lower right",fontsize=9)

    a=axes[1,0];positions=np.arange(len(POLICIES))
    for index, (rows,label,color) in enumerate(((base_rows,"Base game",PALETTE[0]),(module_rows,"Five modules",PALETTE[2]))):
        values=[rows[key]["winRate"]*100 for key in POLICIES]
        error=np.array([[100*(rows[key]["winRate"]-rows[key]["confidenceInterval"][0]) for key in POLICIES],[100*(rows[key]["confidenceInterval"][1]-rows[key]["winRate"]) for key in POLICIES]])
        a.bar(positions+(index-0.5)*0.38,values,width=0.37,label=label,color=color,yerr=error,capsize=2,error_kw={"ecolor":MUTED,"elinewidth":0.9})
    a.axhline(100/3,ls="--",lw=1,color=PALETTE[4],label="Equal three-seat share")
    a.set(title="Held-out, seat-balanced win rates", ylabel="Wins per appearance (%)",xticks=positions,xticklabels=SHORT_NAMES,ylim=(0,85));a.tick_params(axis="x",labelrotation=24);a.legend(fontsize=8,loc="upper left")

    a=axes[1,1]
    for index,(rows,label,color) in enumerate(((base_rows,"Base game",PALETTE[1]),(module_rows,"Five modules",PALETTE[3]))):
        a.barh(positions+(index-0.5)*0.38,[rows[key]["meanScore"] for key in POLICIES],height=0.37,label=label,color=color)
    a.set(title="Mean final prestige across evaluation matches", xlabel="Prestige per appearance",yticks=positions,yticklabels=SHORT_NAMES,xlim=(0,16));a.invert_yaxis();a.legend(loc="lower right",fontsize=9)
    for axis in axes.flat:axis.grid(True)
    fig.savefig(OUTPUT/"strategy_dashboard.png",dpi=115);plt.close(fig)


def rating_dashboard():
    """Draw measured Elo trajectories and the paired random-opponent comparison."""
    scenarios = ("base", "modules")
    leagues = [read(OUTPUT / f"elo_{scenario}.json") for scenario in scenarios]
    benchmarks = [
        read(OUTPUT / f"random_benchmark_{scenario}.json") for scenario in scenarios
    ]
    labels = ("Base rules", "Five modules")
    colors = ("#99acc2", "#a4e3cb", "#b9dfe9", "#f1ce9a", "#a9c1ff", "#c7b5ef", "#f4b6d3", "#c9e4a8")
    names = dict(zip(POLICIES, SHORT_NAMES))
    policy_colors = dict(zip(POLICIES, colors))
    league_rows = [{row["policy"]: row for row in data["standings"]} for data in leagues]
    benchmark_rows = [
        {row["policy"]: row for row in data["standings"]} for data in benchmarks
    ]
    order = sorted(
        POLICIES,
        key=lambda policy: sum(rows[policy]["elo"] for rows in league_rows),
        reverse=True,
    )
    rated_games = sum(len(data["matches"]) for data in leagues)
    random_games = sum(len(data["matches"]) for data in benchmarks)
    history_values = [
        rating
        for data in leagues
        for snapshot in data["elo"]["history"]
        for rating in snapshot["ratings"].values()
    ]
    floor = 100 * np.floor(min(history_values) / 100) - 50
    ceiling = 100 * np.ceil(max(history_values) / 100) + 50

    fig, axes = plt.subplots(2, 2, figsize=(15, 9.8), layout="constrained")
    fig.suptitle(
        f"Archipelago evaluation | {rated_games:,} rated matches · {random_games:,} random-opponent matches",
        fontsize=20,
        fontweight="bold",
    )
    for index, (data, label) in enumerate(zip(leagues, labels)):
        axis = axes[0, index]
        history = data["elo"]["history"]
        matches = [snapshot["match"] for snapshot in history]
        for policy in POLICIES:
            axis.plot(
                matches,
                [snapshot["ratings"][policy] for snapshot in history],
                color=policy_colors[policy],
                linewidth=1.45 if policy != "search" else 2.2,
                label=names[policy],
            )
        axis.axhline(1500, color=TEXT, linewidth=0.8, linestyle="--", alpha=0.5)
        axis.set(
            title=f"{label} | pairwise Elo progression (K = {data['elo']['kFactor']})",
            xlabel="Completed rated matches",
            ylabel="League Elo",
            ylim=(floor, ceiling),
        )
        axis.grid(True)
    axes[0, 0].legend(ncol=2, fontsize=8, loc="lower left")

    axis = axes[1, 0]
    positions = np.arange(len(order))
    for index, (rows, label, marker, color) in enumerate(
        zip(league_rows, labels, ("o", "D"), (PALETTE[0], PALETTE[2]))
    ):
        ratings = [rows[policy]["elo"] for policy in order]
        y = positions + (index - 0.5) * 0.32
        axis.scatter(ratings, y, marker=marker, s=44, label=label, color=color, zorder=4)
        for rating, position in zip(ratings, y):
            axis.annotate(
                f"{rating:.0f}", (rating, position), xytext=(6, 0),
                textcoords="offset points", color=color, fontsize=8, va="center"
            )
    axis.axvline(1500, color=TEXT, linewidth=0.9, linestyle="--", alpha=0.55)
    axis.set(
        title="Final league Elo | same initial rating, independent leagues",
        xlabel="Rating after the final match",
        yticks=positions,
        yticklabels=[names[policy] for policy in order],
        xlim=(floor, ceiling + 60),
    )
    axis.invert_yaxis()
    axis.grid(True, axis="x")
    axis.legend(fontsize=9, loc="lower right")

    axis = axes[1, 1]
    for index, (rows, label, color) in enumerate(
        zip(benchmark_rows, labels, (PALETTE[0], PALETTE[2]))
    ):
        values = np.array([100 * rows[policy]["winRate"] for policy in order])
        bounds = np.array([rows[policy]["confidenceInterval"] for policy in order]) * 100
        errors = np.maximum(0, np.array([values - bounds[:, 0], bounds[:, 1] - values]))
        axis.errorbar(
            values,
            positions + (index - 0.5) * 0.32,
            xerr=errors,
            fmt="o" if index == 0 else "D",
            color=color,
            ecolor=color,
            markersize=6,
            capsize=3,
            label=label,
        )
    axis.axvline(100 / 3, color=PALETTE[4], linestyle="--", linewidth=1, label="Equal three-seat share")
    axis.set(
        title="Against two random opponents | 300 games per strategy",
        xlabel="Observed focal win share (%) · Wilson 95% intervals",
        yticks=positions,
        yticklabels=[names[policy] for policy in order],
        xlim=(0, 105),
    )
    axis.invert_yaxis()
    axis.grid(True, axis="x")
    axis.legend(fontsize=9, loc="upper left")
    fig.savefig(OUTPUT / "elo_benchmark_dashboard.png", dpi=120)
    plt.close(fig)


def ensemble_dashboard():
    """Visualize measured model ranks and scenario-dependent forecast ranges."""
    example = read(OUTPUT / "ensemble_example.json")
    game = example["game"]
    result = game["result"]
    table = example["table"]["result"]
    candidates = result["ranking"]
    selected = {row["id"] for row in candidates[:6]}
    for member in result["members"]:
        favorite = next(
            row for row in candidates
            if any(p["modelId"] == member["id"] and p["firstChoiceShare"] > 0 for p in row["predictions"])
        )
        selected.add(favorite["id"])
    rows = [row for row in candidates if row["id"] in selected]
    names = [fill(game["candidateLabels"][row["id"]], width=25) for row in rows]
    positions = np.arange(len(rows))
    table_rows = [row for row in table["ranking"] if row["available"]]
    table_positions = np.arange(len(table_rows))

    fig, axes = plt.subplots(2, 2, figsize=(15.5, 10), layout="constrained")
    fig.suptitle("Ensemble scenario analysis | model disagreement and forecast sensitivity", fontsize=20, fontweight="bold")

    axis = axes[0, 0]
    consensus = np.array([100 * row["consensus"] for row in rows])
    bounds = np.array([[100 * min(p["rankScore"] for p in row["predictions"]), 100 * max(p["rankScore"] for p in row["predictions"])] for row in rows])
    errors = np.maximum(0, np.array([consensus - bounds[:, 0], bounds[:, 1] - consensus]))
    axis.errorbar(consensus, positions, xerr=errors, fmt="o", color=PALETTE[0], ecolor=PALETTE[2], capsize=3, markersize=6)
    for position, row in zip(positions, rows):
        axis.text(103, position, f"{100 * row['firstChoiceSupport']:.0f}% votes", color=MUTED, va="center", fontsize=8)
    axis.set(
        title=f"Recorded decision {game['frameIndex']} | consensus and model range",
        xlabel="Normalized rank score (%) · whiskers = min/max model ranks",
        yticks=positions, yticklabels=names, xlim=(-2, 122), xticks=np.arange(0, 101, 20),
    )
    axis.invert_yaxis()
    axis.grid(True, axis="x")

    axis = axes[0, 1]
    matrix = np.array([[prediction["rankScore"] for prediction in row["predictions"]] for row in rows])
    palette = LinearSegmentedColormap.from_list("ensemble-rank", ["#24394f", "#487895", "#ace5ce"])
    axis.imshow(matrix, cmap=palette, vmin=0, vmax=1, aspect="auto")
    abbreviations = dict(zip(POLICIES, SHORT_NAMES))
    for i, row in enumerate(rows):
        for j, prediction in enumerate(row["predictions"]):
            axis.text(j, i, f"#{prediction['rank']:g}", ha="center", va="center", fontsize=8, color="#172a3e" if matrix[i, j] > 0.65 else TEXT)
    axis.set(title="Individual model ranks on the identical candidate set", xticks=range(len(result["members"])), xticklabels=[abbreviations[member["id"]] for member in result["members"]], yticks=positions, yticklabels=names)
    axis.tick_params(axis="x", labelrotation=22)
    axis.grid(False)

    axis = axes[1, 0]
    for i, (label, field, color) in enumerate((("Decision models", "decision", PALETTE[0]), ("Forecast variants", "forecast", PALETTE[2]))):
        axis.barh(table_positions + (i-0.5)*0.32, [row[field]["firstChoiceSupport"]*100 for row in table_rows], height=0.29, color=color, label=label)
    axis.set(title="Table advisor | first-choice votes", xlabel="First-choice support (%)", yticks=table_positions, yticklabels=[fill(row["name"],28) for row in table_rows], xlim=(0,105))
    axis.invert_yaxis()
    axis.grid(True, axis="x")
    axis.legend(fontsize=9)

    axis = axes[1, 1]
    means = np.array([row["meanValue"] for row in table_rows])
    ranges = np.array([row["utilityRange"] for row in table_rows])
    forecast_errors = np.maximum(0, np.array([means-ranges[:,0],ranges[:,1]-means]))
    axis.errorbar(means, table_positions-0.14, xerr=forecast_errors, fmt="o", color=PALETTE[0], capsize=4, label="Mean and between-forecast range")
    axis.errorbar([row["nominal"]["meanValue"] for row in table_rows], table_positions+0.14, xerr=[row["nominal"]["standardError"] for row in table_rows], fmt="D", color=PALETTE[3], capsize=3, label="Nominal mean ± Monte Carlo SE")
    axis.set(title="Table advisor | forecast spread and sampling precision", xlabel="Expected utility", yticks=table_positions, yticklabels=[f"{fill(row['name'],25)}\nGoal chance {row['primaryProbabilityRange'][0]:.0%}–{row['primaryProbabilityRange'][1]:.0%}" for row in table_rows])
    axis.invert_yaxis()
    axis.grid(True, axis="x")
    axis.legend(fontsize=8, loc="lower right")
    fig.savefig(OUTPUT / "ensemble_dashboard.png", dpi=120)
    plt.close(fig)


def point(tile):return sqrt(3)*(tile["q"]+tile["r"]/2),-1.5*tile["r"]


def hexagon(x,y,radius=0.95):return [(x+radius*cos((60*i-30)*pi/180),y+radius*sin((60*i-30)*pi/180)) for i in range(6)]


def board_panel(axis,state):
    centers={tile["id"]:point(tile) for tile in state["tiles"]}
    for tile in state["tiles"]:
        x,y=centers[tile["id"]];resource=tile["resource"];visible=tile["surveyed"] or resource is None
        color="#85c8e8" if resource is None else RESOURCES[resource] if visible else "#8395aa"
        axis.add_patch(Polygon(hexagon(x,y),closed=True,facecolor=color,edgecolor=color,linewidth=0.9,alpha=0.48 if resource is not None else 0.22))
        symbol="≈" if resource is None else "?" if not visible else ["F","O","G","E"][resource]
        axis.text(x,y+0.27,symbol,color=TEXT,weight="bold",ha="center",va="center",fontsize=9)
        axis.text(x,y-0.38,str(tile["id"]+1),color=MUTED,ha="center",fontsize=6)
    for route in state["routes"]:
        a,b=centers[route["a"]],centers[route["b"]]
        axis.plot([a[0],b[0]],[a[1],b[1]],color=BACKGROUND,lw=5,solid_capstyle="round",zorder=3)
        axis.plot([a[0],b[0]],[a[1],b[1]],color=PLAYERS[route["owner"]],lw=2.5,ls="--" if route["mode"]=="ferry" else "-",zorder=4)
    for site in state["sites"]:
        x,y=centers[site["tile"]];color=PLAYERS[site["owner"]]
        axis.add_patch(Circle((x,y),radius=0.31,facecolor=BACKGROUND,edgecolor=color,lw=2,zorder=5))
        axis.text(x,y,str(site["level"]),color=color,fontweight="bold",fontsize=8,ha="center",va="center",zorder=6)
        if site["dock"]:axis.scatter(x+0.31,y-0.3,color=color,s=17,zorder=6)
    xs,ys=zip(*centers.values());axis.set(xlim=(min(xs)-1.2,max(xs)+1.2),ylim=(min(ys)-1.2,max(ys)+1.2),aspect="equal",xticks=[],yticks=[]);axis.grid(False)


def scores(state):
    return [p["shippingPrestige"]+p["charterPrestige"]+p["surveyPrestige"]+sum(p["research"])+sum(s["level"] for s in state["sites"] if s["owner"]==p["id"]) for p in state["players"]]


def advisor_dashboard(demo,example):
    model=example["model"];result=example["result"]
    fig,axes=plt.subplots(2,2,figsize=(14.5,9.2),layout="constrained")
    fig.suptitle("Tabletop decision support | manual state, correlated production and actual strategy replay",fontsize=20,fontweight="bold")
    a=axes[0,0]
    for cell in model["cells"]:
        x,y=point(cell);color=model["resources"][cell["resource"]]["color"] if cell["resource"] is not None else PALETTE[1]
        a.add_patch(Polygon(hexagon(x,y),closed=True,facecolor=color,edgecolor=color,alpha=.46))
        a.text(x,y+.25,cell["event"].upper(),color=TEXT,ha="center",fontweight="bold")
        a.text(x,y-.16,model["resources"][cell["resource"]]["name"][:3] if cell["resource"] is not None else "—",color=TEXT,ha="center",fontsize=9)
        if cell["units"]:a.add_patch(Circle((x,y-.54),.22,facecolor=BACKGROUND,edgecolor=TEXT,lw=1.2));a.text(x,y-.54,str(cell["units"]),color=TEXT,ha="center",va="center",fontsize=8)
    coords=np.array([point(cell) for cell in model["cells"]]);a.set(xlim=(coords[:,0].min()-1.1,coords[:,0].max()+1.1),ylim=(coords[:,1].min()-1.1,coords[:,1].max()+1.1),aspect="equal",xticks=[],yticks=[],title="Editable example board · event trigger and productive units")

    a=axes[0,1];available=[row for row in result["ranking"] if row["available"]];names=[row["name"] for row in available];positions=np.arange(len(available));
    a.barh(positions-.18,[row["meanValue"] for row in available],height=.34,color=PALETTE[0],label="Expected goal utility",xerr=[1.96*row["standardError"] for row in available],capsize=3,error_kw={"ecolor":TEXT})
    a.barh(positions+.18,[row["score"] for row in available],height=.34,color=PALETTE[2],label="Risk-adjusted score")
    a.set(yticks=positions,yticklabels=names,xlabel="Utility",title=f"Ranked options · {result['trials']:,} shared trials each");a.invert_yaxis();a.legend(fontsize=9,loc="lower right")

    a=axes[1,0];bottom=np.zeros(len(available));
    for index,resource in enumerate(model["resources"]):
        production=[row["expectedProduction"][index] for row in available]
        a.bar(positions,production,bottom=bottom,color=resource["color"],width=.65,label=resource["name"]);bottom+=production
    a.set(xticks=positions,xticklabels=names,ylabel="Units per simulated period",title="Expected resource production by candidate");a.tick_params(axis="x",labelrotation=16);a.legend(fontsize=8,ncol=2,loc="upper right")

    a=axes[1,1];frames=demo["frames"];steps=[frame["steps"] for frame in frames];values=np.asarray([scores(frame) for frame in frames]);
    for i,player in enumerate(frames[0]["players"]):a.step(steps,values[:,i],where="post",color=PLAYERS[i],lw=2.2,label=player["name"])
    a.axhline(frames[0]["config"]["targetScore"],color=PALETTE[4],ls="--",linewidth=1.1,label="Prestige target")
    a.set(xlabel="Recorded action index",ylabel="Prestige",title="Actual all-module match · prestige trajectories");a.legend(fontsize=8,ncol=2)
    for axis in (axes[0,1],axes[1,0],axes[1,1]):axis.grid(True)
    fig.savefig(OUTPUT/"advisor_dashboard.png",dpi=115);plt.close(fig)


def animate(demo):
    frames=demo["frames"];steps=np.asarray([state["steps"] for state in frames]);values=np.asarray([scores(state) for state in frames]);images=[]
    for index in np.unique(np.linspace(0,len(frames)-1,44,dtype=int)):
        state=frames[index];fig=plt.figure(figsize=(11,7),dpi=90,layout="constrained");grid=fig.add_gridspec(2,2,width_ratios=[1.6,1]);a=fig.add_subplot(grid[:,0]);b=fig.add_subplot(grid[0,1]);c=fig.add_subplot(grid[1,1]);
        fig.suptitle(f"Archipelago expedition · round {state['round']} · action {state['steps']}/{demo['steps']}",color=TEXT,fontsize=18,fontweight="bold")
        board_panel(a,state);a.set_title("Connected depots, ferries and surveyed regions")
        points=scores(state);players=[player["name"] for player in state["players"]]
        bars=b.barh(np.arange(len(players)),points,color=PLAYERS[:len(players)],height=.55);b.bar_label(bars,padding=4,color=TEXT);b.set(yticks=range(len(players)),yticklabels=players,xlim=(0,max(18,state["config"]["targetScore"]+2)),xlabel="Prestige",title=f"Weather: {state['weather'].title()}");b.invert_yaxis();b.grid(True,axis="x")
        for i,name in enumerate(players):c.step(steps[:index+1],values[:index+1,i],color=PLAYERS[i],linewidth=2,where="post",label=name)
        c.set(xlim=(0,demo["steps"]+1),ylim=(0,state["config"]["targetScore"]+2),xlabel="Recorded actions",ylabel="Prestige",title="Actual progress");c.grid(True);c.legend(fontsize=8,ncol=2,loc="upper left")
        fig.canvas.draw();images.append(Image.fromarray(np.asarray(fig.canvas.buffer_rgba()).copy()).convert('RGB').quantize(colors=160));plt.close(fig)
    images[0].save(OUTPUT/"expedition.gif",save_all=True,append_images=images[1:],duration=150,loop=0,optimize=True)


def main():
    style();demo=read(OUTPUT/"demo.json");example=read(OUTPUT/"advisor_example.json")
    learning_dashboard();rating_dashboard();ensemble_dashboard();advisor_dashboard(demo,example);animate(demo)
    print("Generated four four-panel dashboards and a 44-frame animation from actual learning, tournament, ensemble, benchmark, advisor and replay records.")


if __name__=="__main__":main()
