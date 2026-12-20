// Fills in and saves the chef's "Add a dish" form.
export async function fillDish(page) {
  await page.getByLabel('Photo').setInputFiles('site/img/upma-480.webp');
  await page.locator('#dprev img').waitFor();
  await page.getByLabel('Name', { exact: true }).fill('Thalipeeth');
  await page.getByLabel('Short description').fill('Multigrain flatbread with curd.');
  await page.getByLabel('What’s in the box').fill('Thalipeeth ×2\nCurd');
  await page.getByLabel('Price').fill('95');
  for (const [label, v] of [['Calories', 340], ['Protein', 10], ['Carbs', 48], ['Fat', 11], ['Fibre', 7]]) await page.getByLabel(label).fill(String(v));
  await page.getByRole('button', { name: 'Add to the menu' }).click();
}
