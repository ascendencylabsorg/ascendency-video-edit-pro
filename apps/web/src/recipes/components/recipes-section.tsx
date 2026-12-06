"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon } from "@hugeicons/core-free-icons";
import type { VisualElement } from "@/timeline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Section,
	SectionContent,
	SectionField,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import { findTrackInSceneTracks } from "@/timeline/track-element-update";
import { isVisualElement } from "@/timeline/element-utils";
import { uniqueName } from "@/effects/presets";
import { downloadBlob } from "@/utils/browser";
import {
	BUILT_IN_RECIPES,
	buildApplyRecipeCommand,
	loadRecipes,
	parseRecipeFile,
	recipeFileJson,
	recipeFileName,
	recipeFromClip,
	saveRecipes,
	type Recipe,
} from "@/recipes/recipes";
import {
	filterGallery,
	GALLERY_RECIPES,
	RECIPE_CATEGORIES,
	type RecipeCategoryId,
} from "@/recipes/gallery";

/**
 * A recipe is a look plus the animations that come with it, saved as an open file. This lists the
 * four built-in ones and the user's own, and puts them on a clip or a whole track in one undo.
 */
export function RecipesSection({
	element,
	trackId,
}: {
	element: VisualElement;
	trackId: string;
}) {
	const editor = useEditor();
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [name, setName] = useState("");
	const [recipes, setRecipes] = useState<Recipe[]>(() => loadRecipes());
	const effects = element.effects ?? [];
	const canSave = effects.length > 0 && name.trim().length > 0;
	const [galleryCategory, setGalleryCategory] =
		useState<RecipeCategoryId | null>(null);
	const [gallerySearch, setGallerySearch] = useState("");
	const galleryRecipes = filterGallery({
		recipes: GALLERY_RECIPES,
		categoryId: galleryCategory,
		search: gallerySearch,
	});

	const trackTargets = () => {
		const track = findTrackInSceneTracks({
			tracks: editor.scenes.getActiveScene().tracks,
			trackId,
		});
		return (track?.elements ?? [])
			.filter(isVisualElement)
			.sort((a, b) => a.startTime - b.startTime)
			.map((target) => ({ element: target, trackId }));
	};

	const handleApply = ({
		recipe,
		scope,
	}: {
		recipe: Recipe;
		scope: "clip" | "track";
	}) => {
		try {
			const canvas = editor.project.getActive().settings.canvasSize;
			const targets =
				scope === "track" ? trackTargets() : [{ element, trackId }];
			if (targets.length === 0) {
				toast.info("No clips on this track.");
				return;
			}

			editor.command.execute({
				command: buildApplyRecipeCommand({ recipe, targets, canvas }),
			});
			toast.success(
				targets.length === 1
					? "Recipe applied"
					: `Recipe applied to ${targets.length} clips`,
			);
		} catch (error) {
			console.error(error);
			toast.error("Could not apply this recipe.");
		}
	};

	const handleSave = () => {
		if (!canSave) return;
		const recipe = recipeFromClip({
			name: uniqueName({
				name,
				existing: recipes.map((candidate) => candidate.name),
			}),
			element,
		});
		setRecipes(saveRecipes({ recipes: [...recipes, recipe] }));
		setName("");
		toast.success("Recipe saved");
	};

	const handleDelete = ({ recipe }: { recipe: Recipe }) => {
		setRecipes(
			saveRecipes({
				recipes: recipes.filter((candidate) => candidate.id !== recipe.id),
			}),
		);
		toast.success("Recipe deleted");
	};

	const handleSaveToFile = ({ recipe }: { recipe: Recipe }) => {
		downloadBlob({
			blob: new Blob([recipeFileJson({ recipe })], {
				type: "application/json",
			}),
			filename: recipeFileName({ name: recipe.name }),
		});
		toast.success("Recipe saved to a file");
	};

	const handleFileChange = async ({
		event,
	}: {
		event: ChangeEvent<HTMLInputElement>;
	}) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;

		const parsed = parseRecipeFile({
			text: await file.text(),
			existingNames: recipes.map((candidate) => candidate.name),
		});
		if (!parsed.ok) {
			toast.error(parsed.error);
			return;
		}

		setRecipes(saveRecipes({ recipes: [...recipes, parsed.recipe] }));
		toast.success("Recipe loaded");
	};

	return (
		<Section showTopBorder showBottomBorder={false}>
			<SectionHeader>
				<SectionTitle>Recipes</SectionTitle>
			</SectionHeader>
			<SectionContent className="flex flex-col gap-3">
				<SectionField label="Gallery">
					<div className="flex flex-wrap gap-1">
						<Button
							type="button"
							variant={galleryCategory === null ? "secondary" : "ghost"}
							size="sm"
							onClick={() => setGalleryCategory(null)}
						>
							All
						</Button>
						{RECIPE_CATEGORIES.map((category) => (
							<Button
								key={category.id}
								type="button"
								variant={
									galleryCategory === category.id ? "secondary" : "ghost"
								}
								size="sm"
								onClick={() => setGalleryCategory(category.id)}
							>
								{category.label}
							</Button>
						))}
					</div>
				</SectionField>
				<Input
					aria-label="Search looks"
					placeholder="Search looks"
					value={gallerySearch}
					onChange={(event) => setGallerySearch(event.target.value)}
					className="h-8"
				/>
				{galleryRecipes.length === 0 ? (
					<p className="text-muted-foreground text-xs">No looks match.</p>
				) : (
					<ul className="flex flex-col gap-1">
						{galleryRecipes.map((recipe) => (
							<li key={recipe.id} className="flex items-center gap-2">
								<span className="min-w-0 flex-1 truncate text-xs">
									{recipe.name}
								</span>
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="h-8 text-xs"
									onClick={() => handleApply({ recipe, scope: "clip" })}
								>
									This clip
								</Button>
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="h-8 text-xs"
									onClick={() => handleApply({ recipe, scope: "track" })}
								>
									Whole track
								</Button>
							</li>
						))}
					</ul>
				)}
				<ul className="flex flex-col gap-1">
					{[...BUILT_IN_RECIPES, ...recipes].map((recipe) => {
						const isSaved = recipes.some(
							(candidate) => candidate.id === recipe.id,
						);
						return (
							<li key={recipe.id} className="flex items-center gap-2">
								<span className="min-w-0 flex-1 truncate text-xs">
									{recipe.name}
								</span>
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="h-8 text-xs"
									onClick={() => handleApply({ recipe, scope: "clip" })}
								>
									This clip
								</Button>
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="h-8 text-xs"
									onClick={() => handleApply({ recipe, scope: "track" })}
								>
									Whole track
								</Button>
								{isSaved && (
									<>
										<Button
											type="button"
											variant="outline"
											size="sm"
											className="h-8 text-xs"
											onClick={() => handleSaveToFile({ recipe })}
										>
											Save to a file
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="icon"
											aria-label={`Delete ${recipe.name}`}
											onClick={() => handleDelete({ recipe })}
										>
											<HugeiconsIcon icon={Delete02Icon} />
										</Button>
									</>
								)}
							</li>
						);
					})}
				</ul>
				<SectionField label="Recipe name">
					<Input
						aria-label="Recipe name"
						placeholder="Name this recipe"
						value={name}
						onChange={(event) => setName(event.target.value)}
						className="h-8"
					/>
				</SectionField>
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="h-8 text-xs"
					disabled={!canSave}
					onClick={handleSave}
				>
					Save this clip as a recipe
				</Button>
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="h-8 text-xs"
					onClick={() => fileInputRef.current?.click()}
				>
					Load from a file
				</Button>
				<input
					ref={fileInputRef}
					type="file"
					accept=".json,application/json"
					className="hidden"
					onChange={(event) => void handleFileChange({ event })}
				/>
			</SectionContent>
		</Section>
	);
}
