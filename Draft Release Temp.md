# Draft Release Notes

## ✨ New Features

- Added support for assigning multiple categories to a single recipe (e.g. "Primi" + "Vegetariano") — pick as many as you like from the new tap-to-select category picker when creating or editing a recipe
- Added multi-category badges on recipe cards, showing up to two categories with a "+N" indicator when a recipe has more
- Improved AI category suggestions (PDF upload, free text, and Chat AI) to propose up to three relevant categories per recipe instead of just one, with the ability to add or remove suggested categories before saving
- Added a dark mode — pick Light, Dark, or System (which follows your device) from the new theme switcher in the sidebar on desktop and the "More" menu on mobile; your choice is remembered and the app no longer flashes white when you reload in dark mode
- Added a Pantry (Dispensa) page to track what you have at home — items are organised by food category, each with quantity, storage location (fridge, pantry, or freezer), and an optional expiry date
- Added an expiring-items strip at the top of the Pantry page so items that are expired, due today, or running low are always visible at a glance
- Added a "Con quello che hai" section on the Pantry page that suggests recipes from your cookbook whose ingredients you already have in the pantry
- Added position filters, a search field, and a "show expiring only" toggle to the Pantry page so you can quickly find what you are looking for
- Added two ways to fill the pantry: a full manual form, or in one step from the items you checked off on the shopping list
- Added a quick-action sheet on pantry items — a bottom sheet on phones, a centred window on desktop — to mark an item as consumed, move it between fridge, pantry and freezer, edit it, or delete it after a confirmation. "Consumato" takes one piece off counted items and offers "Un po' (−25%)", "Metà (−50%)" and "Tutto" for items measured in grams or litres
- Added a Pantry summary sidebar on desktop with counts for expiring items, low-stock items, and total items across the three storage locations
- Added the Pantry page to the main navigation — it is now the second tab on the mobile bottom bar and appears in the sidebar on desktop

- Added a Weekly Shopping List page that automatically generates your shopping list from the current week's meal plan — ingredients from all recipes are aggregated and organised by section
- Added the ability to check off items as you shop, with a progress bar showing how many items you have left
- Added support for adding custom items to the shopping list manually, so you can include things not in your meal plan — also on weeks without a meal plan
- Added week navigation on the shopping list page so you can view the list for past and future weeks
- Added a collapsed "Hai già in casa" section to the shopping list for ingredients your pantry already covers, so they no longer count as items to buy. Tap "Mi serve comunque" to put one back in the list, or "Ce l'ho già" to set it aside again
- Added pantry stock hints on shopping list items you only partly have, such as "In dispensa: 50 g · mancano 50 g", so you know exactly how much to buy
- Added "Forse ce l'hai già" suggestions when a shopping list item looks like something in your pantry under a different name (e.g. "spaghetti" and "Spaghetti fini"). Confirm once with "Sì, è lo stesso" and the app remembers the link for the shopping list and for cooking
- Added an "Aggiungi alla dispensa" button that saves every item you checked off on the shopping list to the pantry in one go, with quantity, category, location and expiry pre-filled and editable. Items you already had are topped up instead of duplicated, and only the missing amount is pre-filled
- Added a "Per reparto" view to the shopping list that groups everything by supermarket department (produce, dairy, meat, frozen, bakery, and more) instead of by recipe, so shopping follows the store's layout. Switch back to the familiar recipe view anytime with the toggle at the top of the list, and permanently correct a misclassified item with "Sposta in reparto…"
- Added a new Statistics page to track your most cooked recipes, total completed cooking sessions, and recent completions
- Added cooking history tracking so completed sessions can power long-term stats and activity insights
- Added manual step reordering when creating or editing recipes
- Added dynamic ingredient quantities inside recipe steps, so preparation text can stay in sync with serving changes
- Added a "Chat AI" tab in the AI Assistant page for multi-turn recipe generation
- Added free-text recipe input in the AI Assistant, so you can paste rough notes without uploading a PDF
- Added recipe search with Italian character support and live filtering
- Added support for assigning multiple seasons to a single recipe
- Added a custom Apple home screen icon for iPad and iPhone installs
- Added the Weekly Meal Planner page with one-tap shuffle generation (builds a week from your own recipes by season and category, no AI required) and a manual mode
- Added saved week history in the planner so multiple weekly plans can coexist
- Added week-to-week planner navigation, including empty weeks that open a pre-filled setup screen
- Added saved-week shortcuts during planner setup to reopen existing plans faster
- Added a self-hosted Docker deployment option alongside Vercel
- Added a dedicated Family Profile page to save household members and notes for AI-assisted planning
- Added per-step countdown timers in cooking mode — tap "Start timer" on any step that has a duration to activate a live countdown
- Added support for multiple timers running at the same time, so you can track an oven and a resting time simultaneously
- Added a "Duration (min)" field to the step editor in recipe create and edit, so you can set timers for any step manually
- Added an "Auto-detect durations" button in recipe edit that scans step text and pre-fills durations automatically, without overwriting values you already set
- Added a "Scala la dispensa" step when you finish cooking: the app proposes the pantry quantities you used, already scaled to the servings you cooked, and you can adjust, untick or skip them. Stock never drops below zero, and deleting an unfinished cooking session never touches the pantry
- Added a reshuffle button on each occupied meal slot — click ↺ to swap in a different recipe of the same category without rebuilding the entire week
- Added a day selector to the meal planner so you can plan only specific days (e.g. weekdays only) instead of the full week
- Added a "Copy plan" action in the planner to duplicate a week you liked into another week (it stops you if that week already has a plan)
- Added a "Voglio preparare questo" button on the recipe detail page that adds just that recipe's ingredients to a dedicated section of your shopping list, independent of your weekly meal plan — handy for a one-off dish you want to make outside your usual planning
- Added the ability to check off, remove individual ingredients from, or remove an entire ad-hoc recipe addition in the shopping list — these sections appear even on weeks without a saved meal plan, and stay in sync across your devices
- Added automatic refresh for ad-hoc recipe additions: tapping "Voglio preparare questo" again on a recipe you already added updates its ingredient list in place instead of creating a duplicate section

- Added full nutrition info for recipes: alongside calories per serving, you can now enter or AI-estimate the serving weight and protein/carbs/fat, with kcal per 100 g calculated automatically from the two. The new figures show on the recipe detail page and in the AI extraction preview; recipe cards continue to show calories only
- Added daily protein, carb, and fat totals to the meal planner, shown alongside the calorie totals for each planned day, all expressed per person. As with calories, a day where some recipes are missing an estimate shows a "≥" total instead of hiding the number
- Added a family plan to the meal planner: every meal now knows how many people it is cooked for (your family size by default, adjustable per meal), and the shopping list scales each recipe's quantities to match. Plans created before this update keep their quantities exactly as they were until you set the people on a meal. The number of people you choose when creating a plan is remembered for the meals you add to it later
- Added per-person variants to planned meals, for when someone eats a different dish ("pasta for everyone, minestrone for Sofia"). The variant's ingredients join the shopping list for the right number of people, small initials mark it on the calendar, and the day's calories show each person's own total
- Added an optional "Search the web" toggle to Chat AI, so the assistant can look up real recipes online and cite its sources before generating a result
- Added support for attaching up to 3 photos (max 3 MB total) to a Chat AI message, so you can ask about a dish from a picture or get suggestions from a photo of your ingredients
- Added the ability to add or remove meal types (breakfast, lunch, dinner, etc.) on a meal plan that's already in progress, without having to delete and recreate the whole week
- Added the ability to add back a day you previously removed from a meal plan

- Added two new meal types to the weekly planner: Spuntino (mid-morning snack) and Merenda (afternoon snack) — select them during setup or add them to a plan that's already running, just like breakfast, lunch, or dinner

- Added an "Organizza in sezioni" button on recipes that are one long list, which asks the AI to split them into their real components (e.g. "Per il ragù", "Per la besciamella", "Per l'assemblaggio"). You see the proposed split — with how many ingredients and steps land in each section — before anything is saved, and your ingredient names, quantities and step texts are never rewritten
- Added automatic sections to recipes created with Chat AI and from free text: when a dish has genuinely distinct components, the AI now splits ingredients and method into matching named sections instead of producing one flat list. Simple one-component recipes stay as they are, and recipes imported from a PDF still follow the document exactly

## 🐛 Bug Fixes

- Fixed the shopping list not refreshing immediately after adding/removing a meal type or day, a recipe, or deleting the plan — it previously could take up to two minutes (or a hard refresh) to reflect the change

- Fixed shopping list checked items and custom additions not being saved when switching between devices — your progress is now stored in the cloud and stays in sync across all your devices
- Fixed shopping list check-offs occasionally being lost when you closed the app or switched away right after ticking the last item — pending changes are now saved immediately when you leave or background the page, so items no longer reappear unchecked days later
- Fixed checked-off shopping list items sometimes reverting to unchecked when navigating away from the shopping list and coming back a short while later — your progress now stays in sync immediately instead of momentarily showing an older state
- Fixed recipe filter counts not updating when a season was selected — category and subcategory badges now show the correct number of recipes matching all active filters, not the total across the whole cookbook
- Fixed AI-generated recipe steps showing raw reference tokens like `[QTY:1]` instead of actual ingredient quantities — step descriptions now always display clean, readable text even when the AI's numbering was inconsistent
- Fixed the bottom navigation bar appearing transparent on mobile portrait — it now has a solid background so it is always clearly visible while scrolling the recipe list
- Fixed active cooking sessions not appearing on the "In cucina" page without a hard refresh — the page now updates immediately after starting or finishing a cooking session
- Fixed a brief loading flash on the "In cucina" page that caused visible layout shift between the empty state and the session cards
- Fixed a brief loading flash on the AI Assistant page when switching between the "Free Text" and "Chat AI" tabs — both tabs now load instantly
- Fixed the meal planner sidebar drawer on tablets and mobile landscape so it no longer appears transparent over the page content
- Fixed meal planner AI recipe cards showing a misleading “Save to cookbook” action when the generated recipe payload was no longer complete
- Fixed saving AI-generated planner recipes to the cookbook by normalizing optional recipe fields before persistence
- Fixed the recipe step editor on mobile so step descriptions now use the full available width instead of being squeezed by the move/delete controls
- Fixed the recipe step editor feeling visually pushed to the right during editing, with a calmer in-card step marker and less intrusive controls
- Fixed cooking mode pages displaying with excessive padding on all screen sizes — content was pushed in from both the layout and the page itself
- Fixed recipe page action buttons (Edit, Delete, Start Cooking) overflowing off-screen on narrow mobile phones
- Fixed the AI Assistant tabs (Upload PDF, Free Text, Chat AI) overflowing horizontally on phones narrower than about 400px
- Fixed input fields, dropdowns, and text areas in recipe editing and the family profile page showing a white background instead of the app's warm cream theme
- Fixed ingredient names disappearing from recipe steps when AI-generated or adapted recipes used a quantity reference without explicitly writing the ingredient name in the step text (e.g. "Add 15 g and stir" now correctly shows "Add 15 g of walnuts and stir")
- Fixed AI Assistant requests failing with unauthorized errors after the new protected AI authentication checks
- Fixed cooking sessions closing automatically as soon as all ingredients and steps were checked
- Fixed ingredient quantities not updating when changing the number of servings for recipes added via the free-text AI flow
- Fixed preparation and cooking times showing as N/A for some PDF-extracted recipes
- Fixed the planner "Save to cookbook" action not opening the recipe save panel correctly
- Fixed meal plans not restoring on page reload when the required Firestore index was missing
- Fixed self-hosted Docker Compose startup failing on installations without a `public` assets folder
- Fixed weekly planner navigation sometimes opening the wrong week or suggesting a new plan for an already saved week
- Fixed recipe deletion messaging so it now clearly explains that completed cooking history stays available in Statistics
- Fixed a browser validation error when a step duration exceeded 999 minutes (e.g. "leave to rise for 24 hours")
- Fixed the meal planner "reshuffle" button being invisible on phones — the ↺ swap-recipe button on each meal slot is now always visible on mobile, where it previously only appeared on mouse hover (which phones don't have)
- Fixed the servings selector in cooking mode jumping back to 1 when you cleared the field to type a new number
- Fixed an error while cooking (for example a failed save) replacing the whole screen — problems now show as a dismissible message and your cooking progress stays in view

- Fixed meal rows in the weekly planner sometimes displaying out of the natural order of the day (e.g. adding breakfast to an existing plan could show it after lunch and dinner instead of first) — meal rows now always follow breakfast → morning snack → lunch → afternoon snack → dinner, including in plans saved before this fix
- Fixed today's highlight in the weekly planner, which showed a cold blue outline on desktop and no highlight at all on phones — today is now marked in terracotta on both
- Fixed soft color tints, hover states and outlines that were silently missing across the app (selected items, badges, panels), and the harsh near-white divider lines in dark mode — both themes now show the warm, low-contrast borders and backgrounds they were designed with

- Fixed recipe sections disappearing on import when their name did not start with "per" — a cookbook heading like "La pasta" or "Il ragù" was silently dropped and its ingredients ended up in one unlabelled list. Section names are now kept exactly as written, with or without "per", and a trailing colon no longer breaks them
- Fixed recipe sections being listed alphabetically instead of in the order you actually cook them — a cake now shows its base before its cream, rather than the other way round
- Fixed sections you created by hand in the recipe editor always being pushed to the bottom in an unpredictable order — they now stay where you put them
- Fixed the Ingredients and Preparation columns of the same recipe showing its sections in different orders — both now follow the order of the method

## 🔧 Improvements

- Improved the shopping list so the same ingredient is merged across recipes even when written in different but compatible units (e.g. 200 g + 1 kg → 1,2 kg) or as singular/plural or accented spellings (e.g. pomodoro/pomodori)
- Improved the shopping list so it never asks you to buy tap water or ice: "Acqua", "Acqua di cottura della pasta" or "Ghiaccio" in a recipe stay out of the list, while anything you add by hand is always kept
- Improved the meal planner by letting you remove individual days from an already generated week without rebuilding the whole plan
- Improved planner loading behavior by removing distracting global loading flashes on protected pages
- Improved the meal planner layout: the calendar now comes first with the plan's days and meals tucked into a collapsible summary, setup is split into an essential card plus optional shuffle rules, there is an "Oggi" shortcut back to the current week, and on phones the week opens on today
- Improved the meal editor in the planner: tapping anywhere on a planned meal opens a single panel where you change the recipe, the number of people and the variants without it closing after every choice
- Improved desktop readability in the meal planner so long recipe names are easier to read in the weekly grid
- Improved the AI Assistant startup path by loading cookbook data only when the chat tab actually needs it
- Improved recipe page filter performance and planner-related loading responsiveness across the app
- Improved the overall app atmosphere with a more cinematic editorial shell, including warmer framed surfaces, softer depth, and a more immersive cookbook feel across the dashboard
- Improved the main navigation across desktop and mobile with more refined header, sidebar, bottom navigation, and “More” sheet styling
- Improved the Recipes page, recipe cards, recipe detail view, and AI Assistant with a more cohesive editorial presentation and stronger visual continuity
- Improved the login and registration experience with a warmer cookbook-style layout, clearer messaging, and cleaner inline error feedback
- Improved loading moments across the app with more polished, contextual waiting states on key pages such as Recipes, Meal Planner, Shopping List, Statistics, and the AI Assistant
- Improved empty states across key pages so first-time and no-result screens now feel more intentional and easier to understand
- Improved AI Assistant feedback panels for warnings, errors, and ready-to-save results with a more consistent visual style
- Improved AI features to show a clear message when the assistant cannot process a request, instead of an empty result, and a readable error with the status code when the server does not answer properly, instead of a technical parsing error
- Improved the AI chat experience with a more refined welcome state, clearer message bubbles, and a smoother typing indicator
- Improved in-app toast notifications with a more cohesive visual style that matches the app's warm editorial theme

- Updated the app favicon to a warm terracotta open book design, better reflecting the cookbook aesthetic and color palette
- Improved recipe cards with a subtle lift on hover, making them feel more responsive and inviting to tap
- Improved the recipe list with a staggered entrance animation — cards reveal in sequence as the page loads, giving the collection a more editorial feel
- Improved the bottom navigation bar with a scale-up effect on the active tab icon and a brief press-down feedback when tapping any tab
- Improved sidebar navigation links with a gentle nudge-right on hover
- Improved cooking mode with an animated progress bar in the footer — the terracotta fill grows smoothly as you check off ingredients and steps, giving a continuous visual sense of progress
- Improved cooking mode timer chips with a slide-in animation when a new timer starts
- Improved the meal planner setup screen and cooking mode setup card with a fade-up entrance animation
- Improved meal planner slots with hover feedback — empty slots scale up slightly to invite interaction, occupied slots gain a subtle shadow on hover
- Improved meal planner slot regeneration state with a pulsing background instead of just a spinner, making it clearer that the whole slot is updating
- Improved mobile meal planner with a staggered entrance for the seven day cards, so the week reveals naturally from top to bottom
- Improved recipe and cooking mode page titles to scale down gracefully on mobile instead of filling the screen at a fixed large size
- Improved the shopping list page layout so the content sits at a comfortable reading width on large screens, matching the style of the statistics and family profile pages
- Improved the meal planner weekly calendar on small landscape phones — day columns now maintain a minimum readable width and the grid scrolls horizontally when needed, instead of squeezing all seven days into illegible narrow cells
- Improved the recipe card design — recipe titles now display in the editorial Bodoni Moda italic font, with the category shown as a small coloured label above the title and a cleaner footer row for cooking time and servings
- Improved the recipe detail page — servings, prep time, cook time, and total time are now shown as a single inline row with large numerals and short labels, replacing four identical boxes that made every recipe look the same
- Improved visual consistency across all pages — every page heading now uses the same editorial italic display font and size, giving the app a more unified and refined look
- Improved the navigation sidebar with semantic grouping — AI tools (AI Assistant, Meal Planner, Shopping List) are now grouped under a clear "AI Tools" section label, with a more refined active page highlight and no unnecessary visual weight
- Improved desktop layout breathing room — the main content area now has more generous horizontal and vertical padding, making pages feel more open and less cramped
- Improved the meal planner week navigation and action buttons — they are now centred above the plan content instead of spread to opposite edges, making the layout feel more balanced

- Improved visual consistency across all pages — completion states (checked ingredients, steps, shopping list sections, and progress bars) now use the design system's sage green accent instead of raw Tailwind colors, keeping the warm terracotta and sage green palette coherent everywhere
- Improved cooking mode stop-timer button hover feedback — the tint now correctly uses the cream foreground color against the terracotta background instead of plain white
- Improved recipe filters on the recipe list page — filters are now hidden by default in a collapsible panel; tap "Filter" to expand season, category, and subcategory controls; active filters appear as removable chips so you always know what is applied
- Improved editorial typography throughout the app — recipe titles, page headings, and section labels (Ingredients, Preparation, Notes) now display in Bodoni Moda italic as intended, giving the interface a stronger cookbook feel
- Improved cooking mode with a persistent "Finish cooking" button in a sticky footer — the button is always visible and activates automatically when all ingredients and steps are checked; it can no longer be accidentally dismissed
- Improved empty states across the app with distinct visuals per page — each empty page now has a relevant emoji, italic heading, and a softer background instead of a generic dashed border
- Improved meal planner slot design — cookbook recipes and AI-generated recipes are now distinguished by small corner badges (book icon vs. sparkle icon) instead of colored side borders
- Improved shopping list week navigation with an explicit "Week of…" label so the selected week is always clear
- Improved the overall visual design with a warm cream background and terracotta accents inspired by Italian cookbooks, replacing the default white interface
- Improved typography throughout the app with Bodoni Moda editorial headings and Jost body text, giving the interface a more refined cookbook feel
- Improved season badges on recipe detail pages to use the app's warm terracotta palette instead of blue
- Improved the Statistics page layout — replaced three identical metric cards with a cleaner editorial summary showing your total count, most-cooked dish, and recent activity in a more readable format
- Improved collapsible sections in cooking mode and the shopping list with smoother, more natural open/close animations
- Improved scrolling performance on the recipe list on mobile — the page no longer stutters when quickly scrolling through many recipes
- Improved scrolling smoothness across all pages in portrait mode on mobile — the app now uses hardware-accelerated scrolling with no blur effects on sticky or fixed navigation elements, eliminating the jank that was visible when scrolling through recipes, the planner, and categories
- Improved the auto-collapse animation when all items in a cooking section are checked — the section now closes more smoothly and quickly
- Improved the app header — the "Il Mio Ricettario" brand name now displays in terracotta, making the identity visible at a glance
- Improved the navigation sidebar — the "AI Tools" section label now uses the sage green accent colour to visually separate it from the main navigation links
- Improved the bottom navigation bar on mobile — the active tab now shows a warm terracotta pill behind the icon, making your current location clearer
- Improved recipe cards — cooking time and servings now display with small icons alongside the text, adding visual warmth without extra noise
- Improved season badges on recipe detail pages — they now correctly display with a terracotta tint background and label (they were previously rendering with no colour due to a palette mismatch)
- Improved the Statistics page — the total cooking count is now shown in terracotta, and the top-ranked recipe gets a subtle highlighted background to help it stand out
- Improved active cooking session cards — recipe titles now use the editorial italic display font, and the ingredients and steps progress indicators now show distinct coloured icons
- Improved bottom navigation on iPhone and iPad to respect the safe area at the bottom of the screen, preventing content from being hidden behind the home indicator
- Improved cooking mode so interactive ingredient and step rows can now be navigated and checked via keyboard, in addition to touch
- Improved cooking mode with a clear "Finish cooking" action after completing a recipe
- Improved cooking mode so ingredient scaling is reflected more consistently across both ingredients and preparation steps
- Improved recipe editing with an automatic step adaptation action to help upgrade older recipes to dynamic quantities
- Improved category creation and editing with a faster preset color palette
- Improved the AI Assistant naming and UX to reflect capabilities beyond PDF extraction
- Improved AI-generated recipes so step quantities can be linked automatically and future serving changes stay more reliable
- Improved AI recipe structure by encouraging shorter, more distinct preparation steps when multiple quantities are involved
- Improved AI-generated recipe cleanup so saved text no longer includes stray markdown symbols
- Improved season labels and icons so they stay consistent across the app
- Improved compatibility for older recipes that still use a single-season format
- Improved planner actions by clearly separating "New plan" from "Delete plan"
- Improved planner recovery when browsing weeks without a saved plan
- Improved the planner setup with always-visible per-meal category cards — set a preferred category and categories to avoid for each meal directly in the setup, no longer hidden behind an "advanced" toggle
- Improved season filtering in the meal planner so the selected season now applies to existing cookbook recipes, not just newly generated ones
- Improved self-hosted setup with a documented fallback for installations that do not want Google sign-in
- Improved AI recipe suggestions so they can optionally take your household composition into account for more suitable quantities
- Improved the AI Assistant by keeping PDF upload focused on pure extraction, without household-based quantity adjustments
- Improved navigation performance so revisiting a recipe page no longer reloads data from the server when the content is still fresh
- Improved the "Save Changes" button in recipe editing so it stays visible at the bottom of the screen while scrolling through long recipes
- Improved AI-assisted recipe formatting and PDF extraction to automatically detect and store step durations, activating the timer button without any manual input
- Improved the meal planner calendar so today's date is visually highlighted, making it easier to orient yourself at a glance
- Improved cooking mode so completed ingredient and step sections turn green with a checkmark, giving clear visual feedback as you work through a recipe
- Improved cooking mode so sections collapse automatically with a smooth animation once all their items are checked, reducing visual noise as you progress through the recipe

- Improved delete confirmations across the app (meal plans, recipes, and cooking sessions) — they now use a styled in-app dialog that matches the warm cookbook theme instead of the browser's plain system pop-up
- Improved error and validation messages (invalid or oversized PDF uploads, recipe save errors) so they appear as in-app toasts instead of browser alert pop-ups
- Improved the readability of recipe names in the meal planner on mobile — meal slot titles are now larger and easier to read at arm's length while cooking
- Improved touch targets in the meal planner header — the week navigation arrows and plan action buttons are now larger and easier to tap on phones
- Improved the category colour palette with warm, earthy tones (terracotta, ochre, olive, sage, cocoa) that match the cookbook aesthetic, replacing the previous bright neon colours
- Improved the meal planner's legacy "recipes to review" section with a calmer, more editorial heading
- Improved the desktop layout so the navigation sidebar, header, and footer now stay fixed in place while only the recipe list scrolls — navigation and the theme switcher are always reachable, even with a long list of recipes
- Improved the cooking screen to feel like the rest of the cookbook — emoji replaced with consistent icons, on-brand warm colours, and a calmer editorial layout
- Improved the recipe checklists for accessibility — ingredient and step items are now fully keyboard-navigable and announce whether they are checked, in both the cooking screen and recipe view
- Improved season badges on recipe cards with descriptive labels, so screen readers announce the season instead of just an icon
- Improved the recipe list error state with a clear "Retry" action instead of a bare error line
- Improved the "Filter" button on the recipes page so it no longer visually competes with the selected season
- Added a warm completion message when you finish cooking a recipe

- Improved AI recipe extraction from photographed and scanned PDFs by moving to a newer, more capable model with higher-resolution image understanding, for more accurate results
- Improved recipe extraction and free-text formatting so that ingredients which never appear in the preparation steps are left out — a stray ingredient mistakenly listed in the source no longer clutters your saved recipe, with a safeguard that keeps every ingredient when the steps are too brief to be sure

## ⚠️ Breaking Changes

- Removed subcategory support entirely, including the management page under Categories — recipes are now organized by one or more categories only. Any previously saved subcategory assignments no longer apply
- Self-hosted installations now need Node.js 22 or later; the provided Docker image already uses it

## 🔒 Security

- Applied further dependency security patches via npm audit (Next.js, and other transitive packages), resolving several high and critical severity advisories
- Updated the server-side Firebase library, the id generator and the remaining patched packages, closing every critical security advisory reported for the app's dependencies
- Test account credentials are no longer shown on the login page by default — they must be explicitly enabled for development environments
- Updated the app to a patched Next.js release to address current framework security advisories
- Updated Next.js to 16.4.6, which fixes critical remote code execution advisories in image optimization (GHSA-2464-fhr4-w9xw) and in cached functions (GHSA-673q-mjm6-r5xr), plus a denial of service in Server Actions (GHSA-p3m5-59mp-jv5r)
- Added server-side authentication checks to all AI-powered endpoints to block unauthenticated access
- Tightened Firebase Storage access rules so authenticated users are limited to their own recipe file paths
- Tightened database access rules so your profile data (family profile, extra shopping items, department preferences) can be read only by you
- Fixed currently auto-remediable npm vulnerabilities through dependency updates

## 📚 Documentation

- Added a full Docker Compose deployment guide for self-hosted setups
- Added clearer setup notes for Google Sign-In on custom domains and self-hosted deployments
- Added deployment guidance explaining which environment variables are required at build time versus runtime
- Added the main Docker Compose workflows for self-hosted users, including build, start, stop, and log commands
- Added setup guidance for Firebase Admin credentials required by protected AI routes in self-hosted deployments
- Added clearer setup guidance for Firebase Admin credentials in local development and Vercel deployments

## 🏗️ Technical

- Added the Firestore-backed `cooking_history` collection to support analytics and cooking completion history
- Added the composite indexes and rules needed for planner history, cooking history, and ordered dashboard queries
- Updated dependency manifests and lockfiles to keep the verified Next.js version aligned across the project
- Migrated all data hooks and pages to React Query for consistent caching and deduplication of Firestore reads
- Upgraded the AI model to Claude Sonnet 5.5 across all recipe endpoints (PDF extraction, free-text formatting, category suggestion, and chat), centralized the model string in a single shared constant, and updated the Anthropic SDK to support per-request reasoning-effort control
