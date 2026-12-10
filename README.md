# Justin Zeting Chen’s personal website

[justinchenz.com](https://justinchenz.com/) · [Curriculum vitae](https://justinchenz.com/cv)

## Build and preview

Run from the repository root with Python 3.9 or later. The build produces the static website in `deploy/dist` and the video files for the media host in `deploy/r2-upload`.

```sh
python3 deploy/build.py
cd deploy
npx wrangler@4.171.0 dev --local
```

The homepage and CV are authored in `prototypes/v9/r2/page` and `prototypes/v8-materials/cv.html`. Research entries come from `prototypes/shared/content.json`. Search descriptions and profile metadata are in `deploy/seo/metadata.json`. The opening video uses the public media hostname configured in `deploy/site.json`.

## Credits

The site includes the font licenses for EB Garamond, Noto Serif TC and Pinyon Script, and the Lenis license beside the bundled library. The seal uses 崇羲篆體, with calligraphy by 王心怡, from Academia Sinica 小學堂. [Typeface credit](https://xiaoxue.iis.sinica.edu.tw/chongxi/) · [CC BY-ND 3.0 TW](https://creativecommons.org/licenses/by-nd/3.0/tw/)

The renders use CC0 materials from ambientCG and Poly Haven. [Paper 001](https://ambientcg.com/view?id=Paper001) · [Poly Haven](https://polyhaven.com/)

The digital Asian studies illustration incorporates the Metropolitan Museum of Art’s public-domain image of a section of the *Senpukuji Burned Sutra*. [Collection record](https://www.metmuseum.org/art/collection/search/902211)
